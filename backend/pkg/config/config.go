package config

import (
	"fmt"
	"strings"
	"time"

	"github.com/acoshift/configfile"
)

type Config struct {
	HTTPAddr          string
	DBURL             string
	DBMaxOpen         int
	DBMaxIdle         int
	DBConnMaxLifetime time.Duration
	DBConnMaxIdleTime time.Duration
	StorageDir        string
	SessionTTL        time.Duration
	CORSOrigin        string
	TrustProxy        bool
	AdminUsername     string
	AdminPassword     string
}

func Load() (*Config, error) {
	r := configfile.NewEnvReader()
	cfg := &Config{
		HTTPAddr:          r.StringDefault("HTTP_ADDR", ":8080"),
		DBURL:             strings.TrimSpace(r.String("DB_URL")),
		DBMaxOpen:         r.IntDefault("DB_MAX_OPEN", 10),
		DBMaxIdle:         r.IntDefault("DB_MAX_IDLE", 5),
		DBConnMaxLifetime: r.DurationDefault("DB_CONN_MAX_LIFETIME", 5*time.Minute),
		DBConnMaxIdleTime: r.DurationDefault("DB_CONN_MAX_IDLE_TIME", 2*time.Minute),
		StorageDir:        r.StringDefault("STORAGE_DIR", "./uploads"),
		SessionTTL:        r.DurationDefault("SESSION_TTL", 24*time.Hour),
		CORSOrigin:        strings.TrimSpace(r.String("CORS_ORIGIN")),
		TrustProxy:        r.BoolDefault("TRUST_PROXY", false),
		AdminUsername:     strings.TrimSpace(r.String("ADMIN_USERNAME")),
		AdminPassword:     r.String("ADMIN_PASSWORD"),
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
	if (c.AdminUsername == "") != (c.AdminPassword == "") {
		return fmt.Errorf("config: ADMIN_USERNAME and ADMIN_PASSWORD must be set together")
	}
	return nil
}
