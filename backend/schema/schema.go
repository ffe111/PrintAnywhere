package schema

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"database/sql/driver"
	"embed"
	"encoding/hex"
	"fmt"
	"io/fs"
	"regexp"
	"sort"
	"strconv"
	"time"
)

//go:embed *.sql
var defaultFiles embed.FS

const migrationLockKey int64 = 0x5072696e74416e79

var migrationNameRe = regexp.MustCompile(`^([0-9]{2})\.sql$`)

type migrationFile struct {
	version  int
	name     string
	content  []byte
	checksum string
}

func Migrate(ctx context.Context, db *sql.DB) error {
	return migrateFS(ctx, db, defaultFiles)
}

func migrateFS(ctx context.Context, db *sql.DB, fsys fs.FS) error {
	migrations, err := loadMigrations(fsys)
	if err != nil {
		return err
	}

	conn, err := db.Conn(ctx)
	if err != nil {
		return fmt.Errorf("schema: acquire conn: %w", err)
	}
	releaseBad := false
	defer func() {
		if releaseBad {
			_ = conn.Raw(func(_ any) error { return driver.ErrBadConn })
		}
		_ = conn.Close()
	}()

	if _, err := conn.ExecContext(ctx, "select pg_advisory_lock($1)", migrationLockKey); err != nil {
		return fmt.Errorf("schema: acquire advisory lock: %w", err)
	}
	defer func() {
		unlockCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := conn.ExecContext(unlockCtx, "select pg_advisory_unlock($1)", migrationLockKey); err != nil {
			releaseBad = true
		}
	}()

	if _, err := conn.ExecContext(ctx, `
		create table if not exists schema_migrations (
			version int primary key,
			checksum text not null,
			applied_at timestamptz not null default now()
		)`); err != nil {
		return fmt.Errorf("schema: ensure ledger: %w", err)
	}

	applied := make(map[int]string)
	rows, err := conn.QueryContext(ctx, "select version, checksum from schema_migrations order by version")
	if err != nil {
		return fmt.Errorf("schema: read ledger: %w", err)
	}
	for rows.Next() {
		var version int
		var checksum string
		if err := rows.Scan(&version, &checksum); err != nil {
			_ = rows.Close()
			return fmt.Errorf("schema: scan ledger: %w", err)
		}
		applied[version] = checksum
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return fmt.Errorf("schema: iterate ledger: %w", err)
	}
	if err := rows.Close(); err != nil {
		return fmt.Errorf("schema: close ledger rows: %w", err)
	}

	available := make(map[int]migrationFile, len(migrations))
	for _, m := range migrations {
		available[m.version] = m
	}
	for version, checksum := range applied {
		m, ok := available[version]
		if !ok {
			return fmt.Errorf("schema: applied migration %02d.sql is missing", version)
		}
		if m.checksum != checksum {
			return fmt.Errorf("schema: checksum mismatch for migration %02d.sql", version)
		}
	}

	for _, m := range migrations {
		if _, ok := applied[m.version]; ok {
			continue
		}
		tx, err := conn.BeginTx(ctx, nil)
		if err != nil {
			return fmt.Errorf("schema: begin migration %s: %w", m.name, err)
		}
		if _, err := tx.ExecContext(ctx, string(m.content)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("schema: apply %s: %w", m.name, err)
		}
		if _, err := tx.ExecContext(ctx,
			"insert into schema_migrations (version, checksum) values ($1, $2)",
			m.version, m.checksum,
		); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("schema: record %s: %w", m.name, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("schema: commit %s: %w", m.name, err)
		}
	}
	return nil
}

func loadMigrations(fsys fs.FS) ([]migrationFile, error) {
	entries, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return nil, fmt.Errorf("schema: read migrations dir: %w", err)
	}

	var migrations []migrationFile
	seen := make(map[int]string)
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || name == "seed.sql" {
			continue
		}
		if len(name) < 4 || name[len(name)-4:] != ".sql" {
			continue
		}
		match := migrationNameRe.FindStringSubmatch(name)
		if match == nil {
			return nil, fmt.Errorf("schema: unsupported migration filename %q (expected 01.sql..99.sql)", name)
		}
		version, err := strconv.Atoi(match[1])
		if err != nil || version < 1 || version > 99 {
			return nil, fmt.Errorf("schema: invalid migration version in %q", name)
		}
		if prev, dup := seen[version]; dup {
			return nil, fmt.Errorf("schema: duplicate migration version %d (%s, %s)", version, prev, name)
		}
		content, err := fs.ReadFile(fsys, name)
		if err != nil {
			return nil, fmt.Errorf("schema: read %s: %w", name, err)
		}
		sum := sha256.Sum256(content)
		seen[version] = name
		migrations = append(migrations, migrationFile{
			version:  version,
			name:     name,
			content:  content,
			checksum: hex.EncodeToString(sum[:]),
		})
	}

	sort.Slice(migrations, func(i, j int) bool {
		return migrations[i].version < migrations[j].version
	})
	for i, m := range migrations {
		expected := i + 1
		if m.version != expected {
			return nil, fmt.Errorf("schema: gapped migration sequence: expected %02d.sql, found %s", expected, m.name)
		}
	}
	return migrations, nil
}
