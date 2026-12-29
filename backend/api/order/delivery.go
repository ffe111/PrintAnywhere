package order

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/moonrhythm/validator"

	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
)

// Who the customer pays for a rider that the shop calls. Empty means the rider,
// for orders placed before there was a choice.
const (
	PayRider = "rider"
	PayShop  = "shop"
)

// paysShopForDelivery reports whether the delivery fee is part of what the customer transfers.
func (r *Receive) paysShopForDelivery() bool {
	return r != nil && r.Booking == "shop" && r.PayVia == PayShop
}

// sameDelivery reports whether a fee quoted for one still holds for the other.
func (r *Receive) sameDelivery(other *Receive) bool {
	return r.paysShopForDelivery() && other.paysShopForDelivery() &&
		r.Method == other.Method && r.Address == other.Address
}

func parseReceive(raw []byte) (*Receive, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return nil, nil
	}
	var r Receive
	if err := json.Unmarshal(trimmed, &r); err != nil {
		return nil, err
	}
	return &r, nil
}

type SetDeliveryParams struct {
	ID  string  `json:"id"`
	Fee float64 `json:"fee"`
}

func (p *SetDeliveryParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	v.Must(pricing.IsPositivePrice(p.Fee) && p.Fee <= 100000, "ค่าส่งต้องมากกว่า 0 บาท")
	return v.Error()
}

// SetDelivery adds the rider fee the shop looked up to what the customer pays.
// It can be corrected until a slip arrives.
func SetDelivery(ctx context.Context, p *SetDeliveryParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var receiveRaw, quoteRaw []byte
		err := pgctx.QueryRow(txctx, `
			select status, receive, quote
			from orders
			where id = $1
			for update`,
			id,
		).Scan(&status, &receiveRaw, &quoteRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		receive, err := parseReceive(receiveRaw)
		if err != nil {
			return err
		}
		if status != StatusAwaitingPayment || !receive.paysShopForDelivery() {
			return codes.New("CONFLICT", "ใส่ค่าส่งไม่ได้แล้ว ลูกค้าส่งสลิปหรือเปลี่ยนวิธีรับไปแล้ว")
		}
		purged, err := hasPurgedFiles(txctx, id)
		if err != nil {
			return err
		}
		if purged {
			return errFilesPurged
		}
		fee := roundBaht(p.Fee)
		if err := saveDelivery(txctx, id, quoteRaw, fee); err != nil {
			return err
		}
		return addEvent(txctx, id, time.Now().UTC(), "delivery_quoted", strconv.FormatFloat(fee, 'f', -1, 64))
	})
	if err != nil {
		return nil, err
	}
	return loadOrder(ctx, id)
}

// saveDelivery replaces any earlier fee. Zero takes it out of the total.
func saveDelivery(ctx context.Context, id string, quoteRaw []byte, fee float64) error {
	var quote pricing.Quote
	if err := json.Unmarshal(quoteRaw, &quote); err != nil {
		return err
	}
	quote.Total = roundBaht(quote.Total - quote.Delivery + fee)
	quote.Delivery = fee
	quoteJSON, err := json.Marshal(quote)
	if err != nil {
		return err
	}
	_, err = pgctx.Exec(ctx, `update orders set quote = $1 where id = $2`, quoteJSON, id)
	return err
}
