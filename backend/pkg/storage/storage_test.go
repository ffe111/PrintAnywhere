package storage_test

import (
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
)

func TestStoreSaveOpenDelete(t *testing.T) {
	root := t.TempDir()
	s, err := storage.New(root)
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
	_, err = os.Stat(filepath.Join(root, "orders", "abc"))
	assert.ErrorIs(t, err, os.ErrNotExist)
	_, err = os.Stat(root)
	assert.NoError(t, err)

	_, err = s.Save("orders/xyz/f1", bytes.NewReader([]byte("one")), 1024)
	require.NoError(t, err)
	_, err = s.Save("orders/xyz/f2", bytes.NewReader([]byte("two")), 1024)
	require.NoError(t, err)
	require.NoError(t, s.Delete("orders/xyz/f1"))
	f2, err := s.Open("orders/xyz/f2")
	require.NoError(t, err)
	_ = f2.Close()
	require.NoError(t, s.Delete("orders/xyz/f2"))
	_, err = os.Stat(filepath.Join(root, "orders", "xyz"))
	assert.ErrorIs(t, err, os.ErrNotExist)
	_, err = os.Stat(filepath.Join(root, "orders"))
	assert.NoError(t, err)
}

func TestStoreDeleteDoesNotRaceConcurrentSave(t *testing.T) {
	cases := []struct {
		name   string
		bucket string
		oldKey func(int) string
		newKey func(int) string
	}{
		{
			name:   "slips",
			bucket: "slips",
			oldKey: func(i int) string { return fmt.Sprintf("slips/old-%d", i) },
			newKey: func(i int) string { return fmt.Sprintf("slips/new-%d", i) },
		},
		{
			name:   "orders",
			bucket: "orders",
			oldKey: func(i int) string { return fmt.Sprintf("orders/old-%d/f1", i) },
			newKey: func(i int) string { return fmt.Sprintf("orders/new-%d/f1", i) },
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			root := t.TempDir()
			s, err := storage.New(root)
			require.NoError(t, err)

			for i := 0; i < 400; i++ {
				oldKey := tc.oldKey(i)
				newKey := tc.newKey(i)
				_, err := s.Save(oldKey, bytes.NewReader([]byte("old")), 1024)
				require.NoError(t, err)

				start := make(chan struct{})
				var saveErr error
				var wg sync.WaitGroup
				wg.Add(2)
				go func() {
					defer wg.Done()
					<-start
					_ = s.Delete(oldKey)
				}()
				go func() {
					defer wg.Done()
					<-start
					_, saveErr = s.Save(newKey, bytes.NewReader([]byte("new")), 1024)
				}()
				close(start)
				wg.Wait()
				require.NoError(t, saveErr, "iter=%d", i)
				require.NoError(t, s.Delete(newKey))
			}

			_, err = os.Stat(filepath.Join(root, tc.bucket))
			assert.NoError(t, err)
		})
	}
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
