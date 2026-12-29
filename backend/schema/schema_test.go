package schema

import (
	"context"
	"os"
	"testing"
	"testing/fstest"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/ffe111/PrintAnywhere/backend/pkg/tu"
)

func TestMain(m *testing.M) {
	os.Exit(tu.Run(m))
}

func TestMigrateFreshAndIdempotent(t *testing.T) {
	db := tu.NewRawDB(t)
	ctx := context.Background()

	require.NoError(t, Migrate(ctx, db))
	require.NoError(t, Migrate(ctx, db))

	var count int
	require.NoError(t, db.QueryRowContext(ctx, "select count(*) from schema_migrations").Scan(&count))
	assert.Equal(t, 10, count)

	var nightMin float64
	require.NoError(t, db.QueryRowContext(ctx, "select (data->>'nightMinimum')::float8 from prices where id = 1").Scan(&nightMin))
	assert.Equal(t, 20.0, nightMin)

	var copyRate, printRate float64
	require.NoError(t, db.QueryRowContext(ctx, "select (data->'rates'->>'copy-a4-bw-single')::float8, (data->'rates'->>'a4-bw-single')::float8 from prices where id = 1").Scan(&copyRate, &printRate))
	assert.Equal(t, 2.0, copyRate)
	assert.Equal(t, 5.0, printRate)
}

func TestMigrateRejectsChecksumMismatchAndMissing(t *testing.T) {
	db := tu.NewRawDB(t)
	ctx := context.Background()

	fs1 := fstest.MapFS{
		"01.sql": {Data: []byte("create table t1 (id int primary key);")},
	}
	require.NoError(t, migrateFS(ctx, db, fs1))

	fsModified := fstest.MapFS{
		"01.sql": {Data: []byte("create table t1 (id int primary key, name text);")},
	}
	err := migrateFS(ctx, db, fsModified)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "checksum mismatch")

	fsMissing := fstest.MapFS{}
	err = migrateFS(ctx, db, fsMissing)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "missing")
}

func TestMigrateRejectsInvalidOrGappedNames(t *testing.T) {
	for _, tc := range []struct {
		name string
		fs   fstest.MapFS
	}{
		{"unsupported 3 digit", fstest.MapFS{"100.sql": {Data: []byte("select 1;")}}},
		{"unsupported 1 digit", fstest.MapFS{"1.sql": {Data: []byte("select 1;")}}},
		{"gapped sequence", fstest.MapFS{
			"01.sql": {Data: []byte("select 1;")},
			"03.sql": {Data: []byte("select 1;")},
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, err := loadMigrations(tc.fs)
			require.Error(t, err)
		})
	}
}

func TestMigrateRollsBackFailedFileOnly(t *testing.T) {
	db := tu.NewRawDB(t)
	ctx := context.Background()

	fsys := fstest.MapFS{
		"01.sql": {Data: []byte("create table ok_table (id int primary key);")},
		"02.sql": {Data: []byte("create table partial_table (id int); select * from nonexistent_table;")},
	}
	err := migrateFS(ctx, db, fsys)
	require.Error(t, err)

	var okExists, partialExists bool
	require.NoError(t, db.QueryRowContext(ctx, "select to_regclass('public.ok_table') is not null").Scan(&okExists))
	require.NoError(t, db.QueryRowContext(ctx, "select to_regclass('public.partial_table') is not null").Scan(&partialExists))
	assert.True(t, okExists)
	assert.False(t, partialExists)

	var maxVersion int
	require.NoError(t, db.QueryRowContext(ctx, "select max(version) from schema_migrations").Scan(&maxVersion))
	assert.Equal(t, 1, maxVersion)
}
