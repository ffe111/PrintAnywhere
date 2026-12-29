package order

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/moonrhythm/validator"

	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
)

var errDiscountClosed = codes.New("CONFLICT", "ปรับราคาไม่ได้แล้ว ลูกค้าส่งสลิปหรือยกเลิกคำขอไปแล้ว")

type RequestDiscountParams struct {
	Token string `json:"token"`
	// Requested is false when the customer stops waiting and pays the full price.
	Requested bool `json:"requested"`
}

func (p *RequestDiscountParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.Token) != "", "token is required")
	return v.Error()
}

func RequestDiscount(ctx context.Context, p *RequestDiscountParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}

	var id string
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var discount sql.NullString
		err := pgctx.QueryRow(txctx, `
			select id, status, discount
			from orders
			where token = $1
			for update`,
			strings.TrimSpace(p.Token),
		).Scan(&id, &status, &discount)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status != StatusAwaitingPayment {
			return codes.New("CONFLICT", "ออเดอร์นี้ส่งสลิปไปแล้ว ขอส่วนลดไม่ได้")
		}
		purged, err := hasPurgedFiles(txctx, id)
		if err != nil {
			return err
		}
		if purged {
			return errFilesPurged
		}
		if discount.Valid && discount.String != DiscountRequested {
			return codes.New("CONFLICT", "ร้านตอบเรื่องราคาแล้ว ดูยอดล่าสุดได้เลย")
		}
		if discount.Valid == p.Requested {
			return nil
		}

		next := sql.NullString{String: DiscountRequested, Valid: p.Requested}
		if _, err := pgctx.Exec(txctx, `update orders set discount = $1 where id = $2`, next, id); err != nil {
			return err
		}
		eventType := "discount_cancelled"
		if p.Requested {
			eventType = "discount_requested"
		}
		return addEvent(txctx, id, time.Now().UTC(), eventType, "")
	})
	if err != nil {
		return nil, err
	}

	orders, err := loadOrdersByIDs(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	return &orders[0], nil
}

type SetDiscountParams struct {
	ID string `json:"id"`
	// Total is the price agreed with the customer. Null keeps the regular price.
	Total *float64 `json:"total"`
}

func (p *SetDiscountParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	v.Must(p.Total == nil || *p.Total >= 0.01, "ราคาที่ตกลงกันต้องมากกว่า 0 บาท")
	return v.Error()
}

// SetDiscount records the outcome of a price talk. The shop can correct it until
// the customer sends a slip.
func SetDiscount(ctx context.Context, p *SetDiscountParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var discount sql.NullString
		var quoteRaw []byte
		err := pgctx.QueryRow(txctx, `
			select status, discount, quote
			from orders
			where id = $1
			for update`,
			id,
		).Scan(&status, &discount, &quoteRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status != StatusAwaitingPayment || !discount.Valid {
			return errDiscountClosed
		}
		purged, err := hasPurgedFiles(txctx, id)
		if err != nil {
			return err
		}
		if purged {
			return errFilesPurged
		}

		var quote pricing.Quote
		if err := json.Unmarshal(quoteRaw, &quote); err != nil {
			return err
		}
		// The price talk is about printing. Any delivery fee is added on top.
		regular := roundBaht(quote.Total + quote.Discount - quote.Delivery)
		if p.Total == nil {
			if err := saveDiscount(txctx, id, quoteRaw, DiscountDeclined, 0); err != nil {
				return err
			}
			return addEvent(txctx, id, time.Now().UTC(), "discount_declined", "")
		}

		total := roundBaht(*p.Total)
		if total >= regular {
			return codes.New("INVALID_REQUEST", "ราคาที่ตกลงกันต้องต่ำกว่าราคาปกติ")
		}
		if err := saveDiscount(txctx, id, quoteRaw, DiscountAgreed, roundBaht(regular-total)); err != nil {
			return err
		}
		return addEvent(txctx, id, time.Now().UTC(), "discount_agreed", strconv.FormatFloat(total, 'f', -1, 64))
	})
	if err != nil {
		return nil, err
	}

	orders, err := loadOrdersByIDs(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	return &orders[0], nil
}

// saveDiscount replaces any earlier discount, always starting from the regular price.
func saveDiscount(ctx context.Context, id string, quoteRaw []byte, state string, amount float64) error {
	var quote pricing.Quote
	if err := json.Unmarshal(quoteRaw, &quote); err != nil {
		return err
	}
	quote.Total = roundBaht(quote.Total + quote.Discount - amount)
	quote.Discount = amount
	quoteJSON, err := json.Marshal(quote)
	if err != nil {
		return err
	}
	_, err = pgctx.Exec(ctx, `update orders set quote = $1, discount = $2 where id = $3`, quoteJSON, state, id)
	return err
}

func addEvent(ctx context.Context, id string, at time.Time, eventType, note string) error {
	_, err := pgctx.Exec(ctx, `
		insert into order_events (order_id, at, type, note)
		values ($1, $2, $3, $4)`,
		id, at, eventType, sql.NullString{String: note, Valid: note != ""},
	)
	return err
}

func roundBaht(amount float64) float64 {
	return math.Round(amount*100) / 100
}
