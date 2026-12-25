package auth

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"sync"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/google/uuid"
	"github.com/moonrhythm/passwordtool"
	"github.com/moonrhythm/validator"

	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
)

const (
	loginMaxFailures    = 5
	loginWindow         = time.Minute
	loginLockout        = time.Minute
	maxConcurrentHashes = 4
)

var (
	maxLimiterEntries = 10000
	dummyHashMu       sync.Mutex
	dummyPasswordHash string
	argonSem          = make(chan struct{}, maxConcurrentHashes)
)

func ensureDummyHash() string {
	dummyHashMu.Lock()
	defer dummyHashMu.Unlock()
	if dummyPasswordHash != "" {
		return dummyPasswordHash
	}
	hash, err := passwordtool.Argon2id{}.Hash("printanywhere-dummy-password")
	if err == nil {
		dummyPasswordHash = hash
	}
	return dummyPasswordHash
}

func comparePassword(ctx context.Context, hash, password string) error {
	select {
	case argonSem <- struct{}{}:
		defer func() { <-argonSem }()
	case <-ctx.Done():
		return ctx.Err()
	}
	return passwordtool.Compare(hash, password)
}

type failBucket struct {
	failures    int
	windowStart time.Time
	lockedUntil time.Time
}

type Service struct {
	SessionTTL time.Duration
	Now        func() time.Time

	mu      sync.Mutex
	buckets map[string]*failBucket
}

func NewService(sessionTTL time.Duration) *Service {
	ensureDummyHash()
	return &Service{
		SessionTTL: sessionTTL,
		buckets:    make(map[string]*failBucket),
	}
}

func (s *Service) now() time.Time {
	if s.Now != nil {
		return s.Now()
	}
	return time.Now()
}

func (s *Service) evictBucketsLocked(now time.Time) {
	for k, b := range s.buckets {
		if !now.Before(b.lockedUntil) && now.Sub(b.windowStart) >= loginWindow {
			delete(s.buckets, k)
		}
	}
	if len(s.buckets) < maxLimiterEntries {
		return
	}
	for k, b := range s.buckets {
		if !now.Before(b.lockedUntil) {
			delete(s.buckets, k)
		}
	}
	if len(s.buckets) < maxLimiterEntries {
		return
	}
	var victimIP, victimAny string
	var earliestIP, earliestAny time.Time
	for k, b := range s.buckets {
		if victimAny == "" || b.lockedUntil.Before(earliestAny) {
			victimAny = k
			earliestAny = b.lockedUntil
		}
		if strings.HasPrefix(k, "ip:") && (victimIP == "" || b.lockedUntil.Before(earliestIP)) {
			victimIP = k
			earliestIP = b.lockedUntil
		}
	}
	if victimIP != "" {
		delete(s.buckets, victimIP)
	} else if victimAny != "" {
		delete(s.buckets, victimAny)
	}
}

func (s *Service) beginLoginAttempt(now time.Time, keys ...string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.buckets == nil {
		s.buckets = make(map[string]*failBucket)
	}
	for _, key := range keys {
		if key == "" {
			continue
		}
		if b, ok := s.buckets[key]; ok && now.Before(b.lockedUntil) {
			return false
		}
	}
	for _, key := range keys {
		if key == "" {
			continue
		}
		b, ok := s.buckets[key]
		if !ok {
			if len(s.buckets) >= maxLimiterEntries {
				s.evictBucketsLocked(now)
			}
			b = &failBucket{windowStart: now}
			s.buckets[key] = b
		} else if now.Sub(b.windowStart) >= loginWindow || (!b.lockedUntil.IsZero() && !now.Before(b.lockedUntil)) {
			b = &failBucket{windowStart: now}
			s.buckets[key] = b
		}
		b.failures++
		if b.failures >= loginMaxFailures {
			b.lockedUntil = now.Add(loginLockout)
		}
	}
	return true
}

func (s *Service) refundKeyLocked(key string) {
	b, ok := s.buckets[key]
	if !ok {
		return
	}
	b.failures--
	if b.failures <= 0 {
		delete(s.buckets, key)
	} else if b.failures < loginMaxFailures {
		b.lockedUntil = time.Time{}
	}
}

func (s *Service) completeLoginSuccess(userKey, ipKey string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if userKey != "" {
		delete(s.buckets, userKey)
	}
	if ipKey != "" {
		s.refundKeyLocked(ipKey)
	}
}

func (s *Service) refundLoginAttempt(keys ...string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, key := range keys {
		if key == "" {
			continue
		}
		s.refundKeyLocked(key)
	}
}

type LoginParams struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (p *LoginParams) Valid() error {
	v := validator.New()
	username := strings.TrimSpace(p.Username)
	v.Must(username != "", "username is required")
	v.Must(len([]rune(username)) <= 128, "username is too long")
	v.Must(p.Password != "", "password is required")
	v.Must(len(p.Password) <= 256, "password is too long")
	return v.Error()
}

type LoginResult struct {
	AccessToken string           `json:"accessToken"`
	ExpiresAt   time.Time        `json:"expiresAt"`
	Admin       pkgauth.Identity `json:"admin"`
}

func (s *Service) Login(ctx context.Context, p *LoginParams) (*LoginResult, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}

	username := strings.TrimSpace(p.Username)
	userKey := "u:" + strings.ToLower(username)
	ipKey := ""
	if ip, ok := pkgauth.ClientIPFromContext(ctx); ok {
		ipKey = "ip:" + ip
	}
	now := s.now()
	if !s.beginLoginAttempt(now, userKey, ipKey) {
		return nil, codes.ErrTooManyRequests
	}

	var adminID uuid.UUID
	var passwordHash string
	err := pgctx.QueryRow(ctx, `
		select id, password_hash
		from admins
		where username = $1`,
		username,
	).Scan(&adminID, &passwordHash)
	if errors.Is(err, sql.ErrNoRows) {
		_ = comparePassword(ctx, ensureDummyHash(), p.Password)
		return nil, codes.ErrInvalidCredentials
	}
	if err != nil {
		s.refundLoginAttempt(userKey, ipKey)
		return nil, err
	}

	if err := comparePassword(ctx, passwordHash, p.Password); err != nil {
		if errors.Is(err, passwordtool.ErrMismatched) || errors.Is(err, passwordtool.ErrInvalidHash) {
			return nil, codes.ErrInvalidCredentials
		}
		s.refundLoginAttempt(userKey, ipKey)
		return nil, err
	}
	s.completeLoginSuccess(userKey, ipKey)

	rawToken, err := pkgauth.GenerateToken()
	if err != nil {
		return nil, err
	}
	ttl := s.SessionTTL
	if ttl <= 0 {
		ttl = 24 * time.Hour
	}
	expiresAt := now.UTC().Add(ttl)

	if _, err := pgctx.Exec(ctx, `
		insert into admin_sessions (token_hash, admin_id, expires_at)
		values ($1, $2, $3)`,
		pkgauth.HashToken(rawToken),
		adminID,
		expiresAt,
	); err != nil {
		return nil, err
	}

	return &LoginResult{
		AccessToken: rawToken,
		ExpiresAt:   expiresAt,
		Admin: pkgauth.Identity{
			AdminID:  adminID,
			Username: username,
		},
	}, nil
}

func Logout(ctx context.Context) error {
	if _, err := pkgauth.Require(ctx); err != nil {
		return err
	}
	tokenHash, ok := pkgauth.TokenHashFromContext(ctx)
	if !ok {
		return codes.ErrUnauthorized
	}
	_, err := pgctx.Exec(ctx, `delete from admin_sessions where token_hash = $1`, tokenHash)
	return err
}

func Me(ctx context.Context) (*pkgauth.Identity, error) {
	id, err := pkgauth.Require(ctx)
	if err != nil {
		return nil, err
	}
	return &id, nil
}

func LookupSession(ctx context.Context, rawToken string) (pkgauth.Identity, string, error) {
	tokenHash := pkgauth.HashToken(rawToken)
	var id pkgauth.Identity
	err := pgctx.QueryRow(ctx, `
		select a.id, a.username
		from admin_sessions s
		join admins a on a.id = s.admin_id
		where s.token_hash = $1 and s.expires_at > now()`,
		tokenHash,
	).Scan(&id.AdminID, &id.Username)
	if errors.Is(err, sql.ErrNoRows) {
		return pkgauth.Identity{}, "", codes.ErrUnauthorized
	}
	if err != nil {
		return pkgauth.Identity{}, "", err
	}
	return id, tokenHash, nil
}

func EnsureAdmin(ctx context.Context, username, password string) error {
	username = strings.TrimSpace(username)
	if username == "" || password == "" {
		return nil
	}
	var exists bool
	if err := pgctx.QueryRow(ctx, `select exists(select 1 from admins where username = $1)`, username).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}
	hash, err := passwordtool.Argon2id{}.Hash(password)
	if err != nil {
		return err
	}
	_, err = pgctx.Exec(ctx, `
		insert into admins (id, username, password_hash)
		values ($1, $2, $3)
		on conflict (username) do nothing`,
		uuid.New(), username, hash,
	)
	return err
}
