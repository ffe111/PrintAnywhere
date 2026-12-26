package config_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/ffe111/PrintAnywhere/backend/pkg/config"
)

func TestLoadRetentionAndCleanupConfig(t *testing.T) {
	t.Setenv("DB_URL", "postgres://localhost/test")

	cfg, err := config.Load()
	require.NoError(t, err)
	assert.Equal(t, 7*24*time.Hour, cfg.FileRetentionDone)
	assert.Equal(t, 48*time.Hour, cfg.FileRetentionAbandoned)
	assert.Equal(t, 90*24*time.Hour, cfg.SlipRetention)
	assert.Equal(t, time.Hour, cfg.CleanupInterval)

	fields := []struct {
		key string
		get func(*config.Config) time.Duration
	}{
		{"FILE_RETENTION_DONE", func(c *config.Config) time.Duration { return c.FileRetentionDone }},
		{"FILE_RETENTION_ABANDONED", func(c *config.Config) time.Duration { return c.FileRetentionAbandoned }},
		{"SLIP_RETENTION", func(c *config.Config) time.Duration { return c.SlipRetention }},
		{"CLEANUP_INTERVAL", func(c *config.Config) time.Duration { return c.CleanupInterval }},
	}
	for _, f := range fields {
		for _, zeroVal := range []string{"0", " 0 "} {
			t.Run("zero_"+f.key+"_"+zeroVal, func(t *testing.T) {
				t.Setenv("DB_URL", "postgres://localhost/test")
				t.Setenv(f.key, zeroVal)
				got, err := config.Load()
				require.NoError(t, err)
				assert.Equal(t, time.Duration(0), f.get(got))
			})
		}
		for _, badVal := range []string{"-1h", "-1", "30d", "0d", "off"} {
			t.Run("invalid_"+f.key+"_"+badVal, func(t *testing.T) {
				t.Setenv("DB_URL", "postgres://localhost/test")
				t.Setenv(f.key, badVal)
				_, err := config.Load()
				assert.Error(t, err)
			})
		}
	}
}

func TestLoadPositiveDurationConfig(t *testing.T) {
	fields := []struct {
		key string
		get func(*config.Config) time.Duration
	}{
		{"DB_CONN_MAX_LIFETIME", func(c *config.Config) time.Duration { return c.DBConnMaxLifetime }},
		{"DB_CONN_MAX_IDLE_TIME", func(c *config.Config) time.Duration { return c.DBConnMaxIdleTime }},
		{"SESSION_TTL", func(c *config.Config) time.Duration { return c.SessionTTL }},
	}
	for _, f := range fields {
		t.Run("valid_"+f.key, func(t *testing.T) {
			t.Setenv("DB_URL", "postgres://localhost/test")
			t.Setenv(f.key, " 10m ")
			got, err := config.Load()
			require.NoError(t, err)
			assert.Equal(t, 10*time.Minute, f.get(got))
		})
		for _, badVal := range []string{"0", "-1m", "10", "bad"} {
			t.Run("invalid_"+f.key+"_"+badVal, func(t *testing.T) {
				t.Setenv("DB_URL", "postgres://localhost/test")
				t.Setenv(f.key, badVal)
				_, err := config.Load()
				assert.Error(t, err)
			})
		}
	}
}
