package config

import (
	"fmt"
	"strings"
	"time"

	"github.com/acoshift/configfile"
)

type Config struct {
	HTTPAddr               string
	DBURL                  string
	DBMaxOpen              int
	DBMaxIdle              int
	DBConnMaxLifetime      time.Duration
	DBConnMaxIdleTime      time.Duration
	StorageDir             string
	SessionTTL             time.Duration
	FileRetentionDone      time.Duration
	FileRetentionAbandoned time.Duration
	SlipRetention          time.Duration
	CleanupInterval        time.Duration
	CORSOrigin             string
	TrustProxy             bool
	AdminUsername          string
	AdminPassword          string
}

func parseDuration(r *configfile.Reader, key string, def time.Duration, allowZero bool) (time.Duration, error) {
	raw := strings.TrimSpace(r.String(key))
	if raw == "" {
		return def, nil
	}
	d, err := time.ParseDuration(raw)
	if err != nil {
		return 0, fmt.Errorf("config: %s is invalid: %w", key, err)
	}
	if allowZero && d < 0 {
		return 0, fmt.Errorf("config: %s must be non-negative", key)
	}
	if !allowZero && d <= 0 {
		return 0, fmt.Errorf("config: %s must be positive", key)
	}
	return d, nil
}

func Load() (*Config, error) {
	r := configfile.NewEnvReader()
	dbConnMaxLifetime, err := parseDuration(r, "DB_CONN_MAX_LIFETIME", 5*time.Minute, false)
	if err != nil {
		return nil, err
	}
	dbConnMaxIdleTime, err := parseDuration(r, "DB_CONN_MAX_IDLE_TIME", 2*time.Minute, false)
	if err != nil {
		return nil, err
	}
	sessionTTL, err := parseDuration(r, "SESSION_TTL", 24*time.Hour, false)
	if err != nil {
		return nil, err
	}
	fileRetentionDone, err := parseDuration(r, "FILE_RETENTION_DONE", 7*24*time.Hour, true)
	if err != nil {
		return nil, err
	}
	fileRetentionAbandoned, err := parseDuration(r, "FILE_RETENTION_ABANDONED", 48*time.Hour, true)
	if err != nil {
		return nil, err
	}
	slipRetention, err := parseDuration(r, "SLIP_RETENTION", 90*24*time.Hour, true)
	if err != nil {
		return nil, err
	}
	cleanupInterval, err := parseDuration(r, "CLEANUP_INTERVAL", time.Hour, true)
	if err != nil {
		return nil, err
	}
	cfg := &Config{
		HTTPAddr:               r.StringDefault("HTTP_ADDR", ":8080"),
		DBURL:                  strings.TrimSpace(r.String("DB_URL")),
		DBMaxOpen:              r.IntDefault("DB_MAX_OPEN", 10),
		DBMaxIdle:              r.IntDefault("DB_MAX_IDLE", 5),
		DBConnMaxLifetime:      dbConnMaxLifetime,
		DBConnMaxIdleTime:      dbConnMaxIdleTime,
		StorageDir:             r.StringDefault("STORAGE_DIR", "./uploads"),
		SessionTTL:             sessionTTL,
		FileRetentionDone:      fileRetentionDone,
		FileRetentionAbandoned: fileRetentionAbandoned,
		SlipRetention:          slipRetention,
		CleanupInterval:        cleanupInterval,
		CORSOrigin:             strings.TrimSpace(r.String("CORS_ORIGIN")),
		TrustProxy:             r.BoolDefault("TRUST_PROXY", false),
		AdminUsername:          strings.TrimSpace(r.String("ADMIN_USERNAME")),
		AdminPassword:          r.String("ADMIN_PASSWORD"),
	}
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	return cfg, nil
}

func (c *Config) Validate() error {
	if c.DBURL == "" {
		return fmt.Errorf("config: DB_URL is required")
	}
	if c.HTTPAddr == "" {
		return fmt.Errorf("config: HTTP_ADDR is required")
	}
	if c.DBMaxOpen <= 0 {
		return fmt.Errorf("config: DB_MAX_OPEN must be positive")
	}
	if c.DBMaxIdle < 0 || c.DBMaxIdle > c.DBMaxOpen {
		return fmt.Errorf("config: DB_MAX_IDLE must be between 0 and DB_MAX_OPEN")
	}
	if c.DBConnMaxLifetime <= 0 {
		return fmt.Errorf("config: DB_CONN_MAX_LIFETIME must be positive")
	}
	if c.DBConnMaxIdleTime <= 0 {
		return fmt.Errorf("config: DB_CONN_MAX_IDLE_TIME must be positive")
	}
	if strings.TrimSpace(c.StorageDir) == "" {
		return fmt.Errorf("config: STORAGE_DIR is required")
	}
	if c.SessionTTL <= 0 {
		return fmt.Errorf("config: SESSION_TTL must be positive")
	}
	if c.FileRetentionDone < 0 {
		return fmt.Errorf("config: FILE_RETENTION_DONE must be non-negative")
	}
	if c.FileRetentionAbandoned < 0 {
		return fmt.Errorf("config: FILE_RETENTION_ABANDONED must be non-negative")
	}
	if c.SlipRetention < 0 {
		return fmt.Errorf("config: SLIP_RETENTION must be non-negative")
	}
	if c.CleanupInterval < 0 {
		return fmt.Errorf("config: CLEANUP_INTERVAL must be non-negative")
	}
	if (c.AdminUsername == "") != (c.AdminPassword == "") {
		return fmt.Errorf("config: ADMIN_USERNAME and ADMIN_PASSWORD must be set together")
	}
	return nil
}
