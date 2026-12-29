package order

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/moonrhythm/validator"

	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
)

var (
	bangkokZone = time.FixedZone("Asia/Bangkok", 7*3600)
	reTaxID     = regexp.MustCompile(`^[0-9]{13}$`)
)

// Receipt keeps what was printed on it, so later changes to the shop settings do not alter it.
type Receipt struct {
	Number       string `json:"number"`
	IssuedAt     string `json:"issuedAt"`
	BuyerName    string `json:"buyerName"`
	BuyerAddress string `json:"buyerAddress"`
	// WithDelivery lists the delivery fee paid to the shop.
	WithDelivery bool `json:"withDelivery"`
	ReceiptSettings
}

type ReceiptSettings struct {
	TaxID    string `json:"taxId"`
	Bank     string `json:"bank"`
	Receiver string `json:"receiver"`
}

type IssueReceiptParams struct {
	Token        string `json:"token"`
	Name         string `json:"name"`
	Address      string `json:"address"`
	WithDelivery bool   `json:"withDelivery"`
}

func (p *IssueReceiptParams) Valid() error {
	p.Name = strings.Join(strings.Fields(p.Name), " ")
	p.Address = strings.Join(strings.Fields(p.Address), " ")
	v := validator.New()
	v.Must(strings.TrimSpace(p.Token) != "", "token is required")
	v.Must(p.Name != "" && len([]rune(p.Name)) <= 150, "กรอกชื่อผู้รับใบเสร็จ ไม่เกิน 150 ตัวอักษร")
	v.Must(p.Address != "" && len([]rune(p.Address)) <= 300, "กรอกที่อยู่ในใบเสร็จ ไม่เกิน 300 ตัวอักษร")
	return v.Error()
}

// IssueReceipt numbers a receipt for a paid order. The customer cannot change it afterwards;
// the shop cancels it and the customer asks again.
func IssueReceipt(ctx context.Context, p *IssueReceiptParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}

	var id string
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var issued bool
		err := pgctx.QueryRow(txctx, `
			select id, status,
			       exists(select 1 from receipts r where r.order_id = orders.id and r.cancelled_at is null)
			from orders
			where token = $1
			for update`,
			strings.TrimSpace(p.Token),
		).Scan(&id, &status, &issued)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		switch status {
		case StatusPrinting, StatusReady, StatusDelivering, StatusDone:
		default:
			return codes.New("CONFLICT", "ขอใบเสร็จได้หลังร้านตรวจสลิปผ่านแล้ว")
		}
		if issued {
			return codes.New("CONFLICT", "ออเดอร์นี้ออกใบเสร็จแล้ว ถ้าต้องแก้ไข ติดต่อร้านทาง LINE")
		}

		now := time.Now().UTC()
		year := now.In(bangkokZone).Year() + 543
		var seq int
		if err := pgctx.QueryRow(txctx, `
			insert into receipt_counters (year, last) values ($1, 1)
			on conflict (year) do update set last = receipt_counters.last + 1
			returning last`,
			year,
		).Scan(&seq); err != nil {
			return err
		}
		number := fmt.Sprintf("%d-%04d", year, seq)
		if _, err := pgctx.Exec(txctx, `
			insert into receipts (number, order_id, issued_at, buyer_name, buyer_address, with_delivery, tax_id, bank, receiver)
			select $1, $2, $3, $4, $5, $6, tax_id, bank, receiver
			from receipt_settings
			where id = 1`,
			number, id, now, p.Name, p.Address, p.WithDelivery,
		); err != nil {
			return err
		}
		return addEvent(txctx, id, now, "receipt_issued", number)
	})
	if err != nil {
		return nil, err
	}
	return loadOrder(ctx, id)
}

type CancelReceiptParams struct {
	ID string `json:"id"`
}

func (p *CancelReceiptParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	return v.Error()
}

// CancelReceipt keeps the number on record and lets the customer ask for a new receipt.
func CancelReceipt(ctx context.Context, p *CancelReceiptParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	now := time.Now().UTC()
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var number string
		err := pgctx.QueryRow(txctx, `
			update receipts
			set cancelled_at = $1
			where order_id = $2 and cancelled_at is null
			returning number`,
			now, id,
		).Scan(&number)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.New("CONFLICT", "ออเดอร์นี้ไม่มีใบเสร็จให้ยกเลิก")
		}
		if err != nil {
			return err
		}
		return addEvent(txctx, id, now, "receipt_cancelled", number)
	})
	if err != nil {
		return nil, err
	}
	return loadOrder(ctx, id)
}

type GetReceiptSettingsParams struct{}

func (p *GetReceiptSettingsParams) Valid() error { return nil }

func GetReceiptSettings(ctx context.Context, _ *GetReceiptSettingsParams) (*ReceiptSettings, error) {
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}
	var s ReceiptSettings
	err := pgctx.QueryRow(ctx, `select tax_id, bank, receiver from receipt_settings where id = 1`).
		Scan(&s.TaxID, &s.Bank, &s.Receiver)
	if err != nil {
		return nil, err
	}
	return &s, nil
}

type SaveReceiptSettingsParams struct {
	ReceiptSettings
}

func (p *SaveReceiptSettingsParams) Valid() error {
	p.TaxID = strings.NewReplacer(" ", "", "-", "").Replace(p.TaxID)
	p.Bank = strings.TrimSpace(p.Bank)
	p.Receiver = strings.TrimSpace(p.Receiver)
	v := validator.New()
	v.Must(p.TaxID == "" || reTaxID.MatchString(p.TaxID), "เลขประจำตัวผู้เสียภาษีต้องมี 13 หลัก หรือเว้นว่าง")
	v.Must(len([]rune(p.Bank)) <= 60, "ชื่อธนาคารต้องไม่เกิน 60 ตัวอักษร")
	v.Must(len([]rune(p.Receiver)) <= 60, "ชื่อผู้รับเงินต้องไม่เกิน 60 ตัวอักษร")
	return v.Error()
}

func SaveReceiptSettings(ctx context.Context, p *SaveReceiptSettingsParams) (*ReceiptSettings, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}
	if _, err := pgctx.Exec(ctx, `
		update receipt_settings
		set tax_id = $1, bank = $2, receiver = $3
		where id = 1`,
		p.TaxID, p.Bank, p.Receiver,
	); err != nil {
		return nil, err
	}
	return &p.ReceiptSettings, nil
}

func loadOrder(ctx context.Context, id string) (*Order, error) {
	orders, err := loadOrdersByIDs(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	if len(orders) == 0 {
		return nil, codes.ErrNotFound
	}
	return &orders[0], nil
}
