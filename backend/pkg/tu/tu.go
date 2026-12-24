package tu

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	embeddedpostgres "github.com/fergusstrange/embedded-postgres"
	_ "github.com/lib/pq"
)

type testConfig struct {
	mode          string
	externalURL   string
	cacheDir      string
	repositoryURL string
}

var capturedCfg = testConfig{
	mode:          strings.ToLower(strings.TrimSpace(os.Getenv("TEST_DB_MODE"))),
	externalURL:   strings.TrimSpace(os.Getenv("TEST_DB_URL")),
	cacheDir:      strings.TrimSpace(os.Getenv("TEST_POSTGRES_CACHE_DIR")),
	repositoryURL: strings.TrimSpace(os.Getenv("TEST_POSTGRES_REPOSITORY_URL")),
}

var (
	clusterMu      sync.Mutex
	embedded       *embeddedpostgres.EmbeddedPostgres
	embeddedDir    string
	adminURL       string
	templateURL    string
	startupErr     error
	clusterStarted bool
)

func Run(m *testing.M) int {
	code := m.Run()
	if err := stopCluster(); err != nil {
		fmt.Fprintf(os.Stderr, "tu: cleanup failed: %v\n", err)
		if code == 0 {
			return 1
		}
	}
	return code
}

func NewDB(t *testing.T, migrate func(context.Context, *sql.DB) error) (context.Context, *sql.DB) {
	t.Helper()
	if err := ensureCluster(); err != nil {
		t.Fatalf("tu: start postgres: %v", err)
	}

	dbName := "pa_test_" + randHex(t, 8)
	adminDB, err := sql.Open("postgres", adminURL)
	if err != nil {
		t.Fatalf("tu: open admin db: %v", err)
	}
	defer adminDB.Close()

	createCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if _, err := adminDB.ExecContext(createCtx, fmt.Sprintf(`create database %q encoding 'UTF8' template template0`, dbName)); err != nil {
		t.Fatalf("tu: create db %s: %v", dbName, err)
	}

	t.Cleanup(func() {
		dropDB(t, dbName)
	})

	dbURL := replaceDBName(templateURL, dbName)
	db, err := sql.Open("postgres", dbURL)
	if err != nil {
		t.Fatalf("tu: open test db: %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
	})

	if err := db.PingContext(createCtx); err != nil {
		t.Fatalf("tu: ping test db: %v", err)
	}
	if migrate != nil {
		if err := migrate(createCtx, db); err != nil {
			t.Fatalf("tu: migrate test db: %v", err)
		}
	}
	return pgctx.NewContext(context.Background(), db), db
}

func NewRawDB(t *testing.T) *sql.DB {
	t.Helper()
	if err := ensureCluster(); err != nil {
		t.Fatalf("tu: start postgres: %v", err)
	}

	dbName := "pa_test_" + randHex(t, 8)
	adminDB, err := sql.Open("postgres", adminURL)
	if err != nil {
		t.Fatalf("tu: open admin db: %v", err)
	}
	defer adminDB.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if _, err := adminDB.ExecContext(ctx, fmt.Sprintf(`create database %q encoding 'UTF8' template template0`, dbName)); err != nil {
		t.Fatalf("tu: create db %s: %v", dbName, err)
	}
	t.Cleanup(func() {
		dropDB(t, dbName)
	})

	db, err := sql.Open("postgres", replaceDBName(templateURL, dbName))
	if err != nil {
		t.Fatalf("tu: open raw test db: %v", err)
	}
	t.Cleanup(func() {
		_ = db.Close()
	})
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("tu: ping raw test db: %v", err)
	}
	return db
}

func ensureCluster() error {
	clusterMu.Lock()
	defer clusterMu.Unlock()
	if clusterStarted {
		return startupErr
	}
	clusterStarted = true

	mode := capturedCfg.mode
	if mode == "" {
		mode = "auto"
	}
	switch mode {
	case "external":
		if capturedCfg.externalURL == "" {
			startupErr = fmt.Errorf("TEST_DB_MODE=external requires TEST_DB_URL")
			return startupErr
		}
		if err := configureExternal(capturedCfg.externalURL); err != nil {
			startupErr = err
			return startupErr
		}
		return nil
	case "auto":
		if capturedCfg.externalURL != "" {
			if err := configureExternal(capturedCfg.externalURL); err != nil {
				startupErr = err
				return startupErr
			}
			return nil
		}
	case "embedded":
	default:
		startupErr = fmt.Errorf("invalid TEST_DB_MODE %q (expected auto, embedded, or external)", mode)
		return startupErr
	}

	port, err := freePort()
	if err != nil {
		startupErr = err
		return err
	}
	password := randHexBytes(16)
	dir, err := os.MkdirTemp("", "printanywhere-pg-*")
	if err != nil {
		startupErr = err
		return err
	}
	embeddedDir = dir

	cfg := embeddedpostgres.DefaultConfig().
		Version(embeddedpostgres.PostgresVersion("15.13.0")).
		Port(port).
		Database("postgres").
		Username("postgres").
		Password(password).
		RuntimePath(filepath.Join(dir, "runtime")).
		DataPath(filepath.Join(dir, "data")).
		Encoding("UTF8").
		Locale("C").
		Logger(io.Discard).
		StartTimeout(60 * time.Second)
	if capturedCfg.cacheDir != "" {
		cfg = cfg.CachePath(capturedCfg.cacheDir)
	}
	if capturedCfg.repositoryURL != "" {
		cfg = cfg.BinaryRepositoryURL(capturedCfg.repositoryURL)
	}

	pg := embeddedpostgres.NewDatabase(cfg)
	if err := pg.Start(); err != nil {
		_ = os.RemoveAll(dir)
		embeddedDir = ""
		startupErr = err
		return err
	}
	embedded = pg
	adminURL = fmt.Sprintf("postgres://postgres:%s@127.0.0.1:%d/postgres?sslmode=disable", password, port)
	templateURL = fmt.Sprintf("postgres://postgres:%s@127.0.0.1:%d/%%s?sslmode=disable", password, port)
	return nil
}

func configureExternal(tmpl string) error {
	if strings.Count(tmpl, "%s") != 1 {
		return fmt.Errorf("TEST_DB_URL must contain exactly one %%s database placeholder")
	}
	sample := replaceDBName(tmpl, "postgres")
	parsed, err := url.Parse(sample)
	if err != nil || (parsed.Scheme != "postgres" && parsed.Scheme != "postgresql") {
		return fmt.Errorf("TEST_DB_URL must be a valid postgres:// URL template")
	}
	templateURL = tmpl
	adminURL = sample
	return nil
}

func dropDB(t *testing.T, dbName string) {
	t.Helper()
	if !strings.HasPrefix(dbName, "pa_test_") {
		return
	}
	adminDB, err := sql.Open("postgres", adminURL)
	if err != nil {
		t.Logf("tu: open admin db for drop %s: %v", dbName, err)
		return
	}
	defer adminDB.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_, _ = adminDB.ExecContext(ctx, `select pg_terminate_backend(pid) from pg_stat_activity where datname = $1 and pid <> pg_backend_pid()`, dbName)
	if _, err := adminDB.ExecContext(ctx, fmt.Sprintf(`drop database if exists %q`, dbName)); err != nil {
		t.Logf("tu: drop db %s: %v", dbName, err)
	}
}

func stopCluster() error {
	clusterMu.Lock()
	defer clusterMu.Unlock()

	var firstErr error
	if embedded != nil {
		if err := embedded.Stop(); err != nil {
			firstErr = err
		}
		embedded = nil
	}
	if embeddedDir != "" {
		dir := embeddedDir
		embeddedDir = ""
		if err := os.RemoveAll(dir); err != nil && firstErr == nil {
			firstErr = err
		}
	}
	return firstErr
}

func replaceDBName(tmpl, dbName string) string {
	return strings.Replace(tmpl, "%s", dbName, 1)
}

func freePort() (uint32, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return uint32(ln.Addr().(*net.TCPAddr).Port), nil
}

func randHex(t *testing.T, n int) string {
	t.Helper()
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		t.Fatalf("tu: rand: %v", err)
	}
	return hex.EncodeToString(b)
}

func randHexBytes(n int) string {
	b := make([]byte, n)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
