package order

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"time"

	"github.com/acoshift/pgsql/pgctx"

	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
)

type CleanupPolicy struct {
	DoneFiles      time.Duration
	AbandonedFiles time.Duration
	Slips          time.Duration
}

type CleanupResult struct {
	DoneFiles      int
	AbandonedFiles int
	Slips          int
}

type purgeFileTarget struct {
	orderID string
	fileID  string
}

type purgeSlipTarget struct {
	id      int64
	orderID string
}

const cleanupBatchSize = 500

func Cleanup(ctx context.Context, files *storage.Store, policy CleanupPolicy, now time.Time) (CleanupResult, error) {
	var res CleanupResult
	now = now.UTC()

	if policy.DoneFiles > 0 {
		cutoff := now.Add(-policy.DoneFiles)
		n, err := purgeOrderFiles(ctx, files, now, StatusDone, cutoff)
		res.DoneFiles = n
		if err != nil {
			return res, err
		}
	}

	if policy.AbandonedFiles > 0 {
		cutoff := now.Add(-policy.AbandonedFiles)
		n, err := purgeOrderFiles(ctx, files, now, StatusAwaitingPayment, cutoff)
		res.AbandonedFiles = n
		if err != nil {
			return res, err
		}
	}

	if policy.Slips > 0 {
		cutoff := now.Add(-policy.Slips)
		n, err := purgeSlips(ctx, files, now, cutoff)
		res.Slips = n
		if err != nil {
			return res, err
		}
	}

	return res, nil
}

func purgeOrderFiles(ctx context.Context, files *storage.Store, now time.Time, status string, cutoff time.Time) (int, error) {
	query := `
		select f.order_id, f.id
		from order_files f
		join orders o on o.id = f.order_id
		where f.purged_at is null
		  and o.status = $1
		  and o.discount is distinct from 'requested'
		  and coalesce(
		    (select max(e.at) from order_events e where e.order_id = o.id and e.type in ('discount_agreed', 'discount_declined', 'discount_cancelled', 'delivery_quoted')),
		    o.created_at
		  ) <= $2
		order by o.created_at asc, f.order_id asc, f.id asc
		limit $3`
	if status == StatusDone {
		query = `
		select f.order_id, f.id
		from order_files f
		join orders o on o.id = f.order_id
		where f.purged_at is null
		  and o.status = $1
		  and coalesce(
		    (select max(e.at) from order_events e where e.order_id = o.id and e.type = 'completed'),
		    o.created_at
		  ) <= $2
		order by o.created_at asc, f.order_id asc, f.id asc
		limit $3`
	}

	rows, err := pgctx.Query(ctx, query, status, cutoff, cleanupBatchSize)
	if err != nil {
		return 0, err
	}
	var targets []purgeFileTarget
	for rows.Next() {
		var t purgeFileTarget
		if err := rows.Scan(&t.orderID, &t.fileID); err != nil {
			_ = rows.Close()
			return 0, err
		}
		targets = append(targets, t)
	}
	rowsErr := rows.Err()
	_ = rows.Close()
	if rowsErr != nil {
		return 0, rowsErr
	}

	purged := 0
	for _, t := range targets {
		if ctx.Err() != nil {
			return purged, ctx.Err()
		}
		deleted := false
		err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
			var currentStatus string
			var discount sql.NullString
			var createdAt time.Time
			var completedAt sql.NullTime
			var discountAt sql.NullTime
			err := pgctx.QueryRow(txctx, `
				select status, discount, created_at,
				       (select max(e.at) from order_events e where e.order_id = orders.id and e.type = 'completed'),
				       (select max(e.at) from order_events e where e.order_id = orders.id and e.type in ('discount_agreed', 'discount_declined', 'discount_cancelled', 'delivery_quoted'))
				from orders
				where id = $1
				for update`,
				t.orderID,
			).Scan(&currentStatus, &discount, &createdAt, &completedAt, &discountAt)
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			if currentStatus != status {
				return nil
			}
			if status == StatusDone {
				doneAt := createdAt
				if completedAt.Valid {
					doneAt = completedAt.Time
				}
				if doneAt.After(cutoff) {
					return nil
				}
			} else {
				activeAt := createdAt
				if discountAt.Valid {
					activeAt = discountAt.Time
				}
				if (discount.Valid && discount.String == DiscountRequested) || activeAt.After(cutoff) {
					return nil
				}
			}

			var key string
			err = pgctx.QueryRow(txctx, `
				update order_files
				set purged_at = $1
				where order_id = $2 and id = $3 and purged_at is null
				returning storage_key`,
				now, t.orderID, t.fileID,
			).Scan(&key)
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			if err := files.Delete(key); err != nil {
				return err
			}
			deleted = true
			return nil
		})
		if err != nil {
			slog.Warn("cleanup order file failed", "orderId", t.orderID, "fileId", t.fileID, "error", err)
			continue
		}
		if deleted {
			purged++
		}
	}
	return purged, nil
}

func purgeSlips(ctx context.Context, files *storage.Store, now, cutoff time.Time) (int, error) {
	rows, err := pgctx.Query(ctx, `
		select s.id, s.order_id
		from order_slips s
		join orders o on o.id = s.order_id
		where s.purged_at is null
		  and s.uploaded_at <= $1
		  and o.status <> $2
		order by s.uploaded_at asc, s.id asc
		limit $3`,
		cutoff, StatusSlipReview, cleanupBatchSize,
	)
	if err != nil {
		return 0, err
	}
	var targets []purgeSlipTarget
	for rows.Next() {
		var t purgeSlipTarget
		if err := rows.Scan(&t.id, &t.orderID); err != nil {
			_ = rows.Close()
			return 0, err
		}
		targets = append(targets, t)
	}
	rowsErr := rows.Err()
	_ = rows.Close()
	if rowsErr != nil {
		return 0, rowsErr
	}

	purged := 0
	for _, t := range targets {
		if ctx.Err() != nil {
			return purged, ctx.Err()
		}
		deleted := false
		err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
			var currentStatus string
			err := pgctx.QueryRow(txctx, `
				select status
				from orders
				where id = $1
				for update`,
				t.orderID,
			).Scan(&currentStatus)
			if errors.Is(err, sql.ErrNoRows) || currentStatus == StatusSlipReview {
				return nil
			}
			if err != nil {
				return err
			}
			var key string
			err = pgctx.QueryRow(txctx, `
				update order_slips
				set purged_at = $1
				where id = $2 and purged_at is null and uploaded_at <= $3
				returning storage_key`,
				now, t.id, cutoff,
			).Scan(&key)
			if errors.Is(err, sql.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			if err := files.Delete(key); err != nil {
				return err
			}
			deleted = true
			return nil
		})
		if err != nil {
			slog.Warn("cleanup order slip failed", "slipId", t.id, "error", err)
			continue
		}
		if deleted {
			purged++
		}
	}
	return purged, nil
}
