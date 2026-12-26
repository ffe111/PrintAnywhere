package main

import (
	"context"
	"database/sql"
	"log/slog"
	"os"
	"time"

	"github.com/acoshift/configfile"
	"github.com/acoshift/pgsql/pgctx"
	_ "github.com/lib/pq"
	"github.com/moonrhythm/httpmux"
	"github.com/moonrhythm/parapet"

	"github.com/ffe111/PrintAnywhere/backend/api"
	apiauth "github.com/ffe111/PrintAnywhere/backend/api/auth"
	apiorder "github.com/ffe111/PrintAnywhere/backend/api/order"
	"github.com/ffe111/PrintAnywhere/backend/pkg/config"
	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
	"github.com/ffe111/PrintAnywhere/backend/schema"
)

func main() {
	if err := run(); err != nil {
		slog.Error("server exited with error", "error", err)
		os.Exit(1)
	}
}

func run() error {
	_ = configfile.LoadDotEnv(".env")
	cfg, err := config.Load()
	if err != nil {
		return err
	}

	db, err := sql.Open("postgres", cfg.DBURL)
	if err != nil {
		return err
	}
	defer db.Close()

	db.SetMaxOpenConns(cfg.DBMaxOpen)
	db.SetMaxIdleConns(cfg.DBMaxIdle)
	db.SetConnMaxLifetime(cfg.DBConnMaxLifetime)
	db.SetConnMaxIdleTime(cfg.DBConnMaxIdleTime)

	startupCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	if err := db.PingContext(startupCtx); err != nil {
		return err
	}
	if err := schema.Migrate(startupCtx, db); err != nil {
		return err
	}
	if err := apiauth.EnsureAdmin(pgctx.NewContext(startupCtx, db), cfg.AdminUsername, cfg.AdminPassword); err != nil {
		return err
	}

	files, err := storage.New(cfg.StorageDir)
	if err != nil {
		return err
	}

	if cfg.CleanupInterval > 0 {
		policy := apiorder.CleanupPolicy{
			DoneFiles:      cfg.FileRetentionDone,
			AbandonedFiles: cfg.FileRetentionAbandoned,
			Slips:          cfg.SlipRetention,
		}
		if policy.DoneFiles > 0 || policy.AbandonedFiles > 0 || policy.Slips > 0 {
			cleanupCtx, cancelCleanup := context.WithCancel(context.Background())
			cleanupDone := make(chan struct{})
			go func() {
				defer close(cleanupDone)
				runPass := func() {
					passCtx, cancel := context.WithTimeout(cleanupCtx, 5*time.Minute)
					defer cancel()
					res, err := apiorder.Cleanup(pgctx.NewContext(passCtx, db), files, policy, time.Now())
					if err != nil {
						if cleanupCtx.Err() == nil {
							slog.Error("storage cleanup failed", "error", err)
						}
						return
					}
					if res.DoneFiles > 0 || res.AbandonedFiles > 0 || res.Slips > 0 {
						slog.Info("storage cleanup completed",
							"doneFiles", res.DoneFiles,
							"abandonedFiles", res.AbandonedFiles,
							"slips", res.Slips,
						)
					}
				}
				runPass()
				ticker := time.NewTicker(cfg.CleanupInterval)
				defer ticker.Stop()
				for {
					select {
					case <-cleanupCtx.Done():
						return
					case <-ticker.C:
						runPass()
					}
				}
			}()
			defer func() {
				cancelCleanup()
				<-cleanupDone
			}()
		}
	}

	mux := httpmux.New()
	am := api.NewRPCManager()
	api.Mount(mux, am, api.Dependencies{
		Files:      files,
		SessionTTL: cfg.SessionTTL,
		TrustProxy: cfg.TrustProxy,
	})

	srv := parapet.NewBackend()
	srv.Addr = cfg.HTTPAddr
	srv.Handler = mux
	srv.GraceTimeout = 15 * time.Second
	srv.WaitBeforeShutdown = 0
	if !cfg.TrustProxy {
		srv.TrustProxy = nil
	}
	if cfg.CORSOrigin != "" {
		srv.UseFunc(api.CORSMiddleware(cfg.CORSOrigin))
	}
	srv.UseFunc(pgctx.Middleware(db))

	slog.Info("printanywhere api listening", "addr", cfg.HTTPAddr, "storageDir", cfg.StorageDir)
	return srv.ListenAndServe()
}
