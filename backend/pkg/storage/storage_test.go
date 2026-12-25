package storage_test

import (
	"bytes"
	"io"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
)

func TestStoreSaveOpenDelete(t *testing.T) {
	s, err := storage.New(t.TempDir())
	require.NoError(t, err)

	n, err := s.Save("orders/abc/f1", bytes.NewReader([]byte("hello world")), 1024)
	require.NoError(t, err)
	assert.Equal(t, int64(11), n)

	f, err := s.Open("orders/abc/f1")
	require.NoError(t, err)
	data, err := io.ReadAll(f)
	require.NoError(t, f.Close())
	require.NoError(t, err)
	assert.Equal(t, "hello world", string(data))

	require.NoError(t, s.Delete("orders/abc/f1"))
	require.NoError(t, s.Delete("orders/abc/f1"))
}

func TestStoreRejectsTraversalAndOversize(t *testing.T) {
	s, err := storage.New(t.TempDir())
	require.NoError(t, err)

	for _, key := range []string{"", "../escape", "/etc/passwd", "a/../../b", `a\b`} {
		_, err := s.Save(key, bytes.NewReader([]byte("x")), 10)
		assert.ErrorIs(t, err, storage.ErrInvalidKey, "key=%q", key)
		_, err = s.Open(key)
		assert.ErrorIs(t, err, storage.ErrInvalidKey, "key=%q", key)
	}

	_, err = s.Save("orders/x/big", bytes.NewReader(bytes.Repeat([]byte("a"), 20)), 10)
	assert.ErrorIs(t, err, storage.ErrTooLarge)
}

func TestDetectFileType(t *testing.T) {
	assert.Equal(t, "image/jpeg", storage.DetectFileType([]byte{0xff, 0xd8, 0xff, 0xe0}))
	assert.Equal(t, "image/png", storage.DetectFileType([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a}))
	assert.Equal(t, "application/pdf", storage.DetectFileType([]byte("junk%PDF-1.4\n")))
	assert.Equal(t, "", storage.DetectFileType([]byte("<script>alert(1)</script>")))
}
