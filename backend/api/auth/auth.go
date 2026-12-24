package auth

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/google/uuid"
	"github.com/moonrhythm/passwordtool"
	"github.com/moonrhythm/validator"

	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
)

type Service struct {
	SessionTTL time.Duration
}

type LoginParams struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (p *LoginParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.Username) != "", "username is required")
	v.Must(p.Password != "", "password is required")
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
	var adminID uuid.UUID
	var passwordHash string
	err := pgctx.QueryRow(ctx, `
		select id, password_hash
		from admins
		where username = $1`,
		username,
	).Scan(&adminID, &passwordHash)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, codes.ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}

	if err := passwordtool.Compare(passwordHash, p.Password); err != nil {
		if errors.Is(err, passwordtool.ErrMismatched) || errors.Is(err, passwordtool.ErrInvalidHash) {
			return nil, codes.ErrInvalidCredentials
		}
		return nil, err
	}

	rawToken, err := pkgauth.GenerateToken()
	if err != nil {
		return nil, err
	}
	ttl := s.SessionTTL
	if ttl <= 0 {
		ttl = 24 * time.Hour
	}
	expiresAt := time.Now().UTC().Add(ttl)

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
