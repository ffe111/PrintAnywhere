package auth

import (
	"testing"
	"time"

	"github.com/lib/pq"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestEvictionPreservesActiveLockouts(t *testing.T) {
	origCap := maxLimiterEntries
	maxLimiterEntries = 4
	t.Cleanup(func() { maxLimiterEntries = origCap })

	base := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	svc := NewService(time.Hour)

	for i := 0; i < loginMaxFailures; i++ {
		assert.True(t, svc.beginLoginAttempt(base, "u:admin", ""))
	}
	assert.False(t, svc.beginLoginAttempt(base, "u:admin", ""))

	for i := 0; i < loginMaxFailures; i++ {
		assert.True(t, svc.beginLoginAttempt(base.Add(2*time.Second), "", "ip:203.0.113.10"))
	}
	assert.False(t, svc.beginLoginAttempt(base.Add(2*time.Second), "", "ip:203.0.113.10"))

	assert.True(t, svc.beginLoginAttempt(base.Add(3*time.Second), "u:unlocked1", ""))
	assert.True(t, svc.beginLoginAttempt(base.Add(4*time.Second), "u:unlocked2", ""))
	assert.Len(t, svc.buckets, 4)

	assert.True(t, svc.beginLoginAttempt(base.Add(5*time.Second), "u:newuser", ""))
	assert.Len(t, svc.buckets, 3)
	assert.NotContains(t, svc.buckets, "u:unlocked1")
	assert.NotContains(t, svc.buckets, "u:unlocked2")
	assert.False(t, svc.beginLoginAttempt(base.Add(5*time.Second), "u:admin", ""))
	assert.False(t, svc.beginLoginAttempt(base.Add(5*time.Second), "", "ip:203.0.113.10"))

	for i := 0; i < loginMaxFailures; i++ {
		assert.True(t, svc.beginLoginAttempt(base.Add(6*time.Second), "", "ip:203.0.113.11"))
	}
	for i := 0; i < loginMaxFailures; i++ {
		assert.True(t, svc.beginLoginAttempt(base.Add(7*time.Second), "", "ip:203.0.113.12"))
	}
	for i := 0; i < loginMaxFailures; i++ {
		assert.True(t, svc.beginLoginAttempt(base.Add(8*time.Second), "", "ip:203.0.113.13"))
	}
	assert.LessOrEqual(t, len(svc.buckets), maxLimiterEntries)
	assert.False(t, svc.beginLoginAttempt(base.Add(8*time.Second), "u:admin", ""))
}

func TestAttemptSuccessAndRefund(t *testing.T) {
	base := time.Date(2026, 12, 25, 10, 0, 0, 0, time.UTC)
	svc := NewService(time.Hour)

	for i := 0; i < loginMaxFailures-1; i++ {
		assert.True(t, svc.beginLoginAttempt(base, "u:admin", "ip:198.51.100.1"))
	}

	assert.True(t, svc.beginLoginAttempt(base, "u:admin", "ip:198.51.100.1"))
	svc.completeLoginSuccess("u:admin", "ip:198.51.100.1")

	assert.True(t, svc.beginLoginAttempt(base, "u:other", "ip:198.51.100.1"))
	svc.refundLoginAttempt("u:other", "ip:198.51.100.1")

	assert.True(t, svc.beginLoginAttempt(base, "u:admin", "ip:198.51.100.1"))
	assert.False(t, svc.beginLoginAttempt(base, "u:admin", "ip:198.51.100.1"))
}

func TestLibPQConfigAcceptsSpecialCharsViaPGPASSWORD(t *testing.T) {
	t.Setenv("PGUSER", "myuser")
	t.Setenv("PGPASSWORD", "p@ss:w/ord#1?a&b%20+c ")
	t.Setenv("PGDATABASE", "mydb")

	cfg, err := pq.NewConfig("postgres://db:5432?sslmode=disable")
	require.NoError(t, err)
	assert.Equal(t, "myuser", cfg.User)
	assert.Equal(t, "p@ss:w/ord#1?a&b%20+c ", cfg.Password)
	assert.Equal(t, "mydb", cfg.Database)
}
