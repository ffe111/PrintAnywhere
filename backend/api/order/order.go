package order

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"mime"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/acoshift/pgsql"
	"github.com/acoshift/pgsql/pgctx"
	"github.com/acoshift/pgsql/pgstmt"
	"github.com/google/uuid"
	"github.com/lib/pq"
	"github.com/moonrhythm/validator"

	apiprice "github.com/ffe111/PrintAnywhere/backend/api/price"
	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
	"github.com/ffe111/PrintAnywhere/backend/pkg/storage"
)

const (
	MaxFiles        = 50
	MaxFileMB       = 50
	MaxOrderMB      = 300
	MaxSlipMB       = 10
	MaxCopies       = 999
	MaxStapleSheets = 100
	MB              = 1024 * 1024

	DefaultPerPage = 50
	MaxPerPage     = 1000

	StatusAwaitingPayment = "awaiting_payment"
	StatusSlipReview      = "slip_review"
	StatusSlipRejected    = "slip_rejected"
	StatusPrinting        = "printing"
	StatusReady           = "ready"
	StatusDelivering      = "delivering"
	StatusDone            = "done"

	DiscountRequested = "requested"
	DiscountAgreed    = "agreed"
	DiscountDeclined  = "declined"
)

var (
	validStatuses = map[string]bool{
		StatusAwaitingPayment: true,
		StatusSlipReview:      true,
		StatusSlipRejected:    true,
		StatusPrinting:        true,
		StatusReady:           true,
		StatusDelivering:      true,
		StatusDone:            true,
	}
	reDigits10 = regexp.MustCompile(`^0\d{9}$`)
	reDigits9  = regexp.MustCompile(`^0\d{8}$`)
)

type Service struct {
	Files      *storage.Store
	WriteOK    func(http.ResponseWriter, *http.Request, any)
	WriteError func(http.ResponseWriter, *http.Request, error)
}

type Customer struct {
	Name  string `json:"name"`
	Phone string `json:"phone"`
}

type Receive struct {
	Method    string `json:"method"`
	Booking   string `json:"booking,omitempty"`
	Name      string `json:"name,omitempty"`
	Phone     string `json:"phone,omitempty"`
	Address   string `json:"address,omitempty"`
	RiderNote string `json:"riderNote,omitempty"`
	// PayVia says who gets the delivery fee, only when the shop calls the rider.
	PayVia string `json:"payVia,omitempty"`
}

type PrintFile struct {
	ID       string             `json:"id"`
	Name     string             `json:"name"`
	Pages    int                `json:"pages"`
	Jobs     []pricing.PrintJob `json:"jobs"`
	Staple   bool               `json:"staple"`
	PurgedAt *string            `json:"purgedAt,omitempty"`
}

var errFilesPurged = codes.New("CONFLICT", "ไฟล์ของออเดอร์นี้หมดอายุแล้ว กรุณาสั่งพิมพ์ใหม่")

func hasPurgedFiles(ctx context.Context, orderID string) (bool, error) {
	var purged bool
	err := pgctx.QueryRow(ctx, `select exists(select 1 from order_files where order_id = $1 and purged_at is not null)`, orderID).Scan(&purged)
	return purged, err
}

type OrderEvent struct {
	At   string `json:"at"`
	Type string `json:"type"`
	Note string `json:"note,omitempty"`
}

type Order struct {
	ID        string        `json:"id"`
	Token     string        `json:"token"`
	CreatedAt string        `json:"createdAt"`
	Status    string        `json:"status"`
	Customer  Customer      `json:"customer"`
	Receive   *Receive      `json:"receive"`
	Files     []PrintFile   `json:"files"`
	Quote     pricing.Quote `json:"quote"`
	Discount  *string       `json:"discount"`
	Events    []OrderEvent  `json:"events"`
	Printed   []string      `json:"printed"`
	// Receipt is the one in force, if any. Cancelled ones only show up in Events.
	Receipt *Receipt `json:"receipt"`
}

type CreateResult struct {
	Token string `json:"token"`
}

func (s *Service) Create(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	r.Body = http.MaxBytesReader(w, r.Body, (MaxOrderMB+5)*MB)
	mr, err := r.MultipartReader()
	if err != nil {
		s.WriteError(w, r, codes.New("INVALID_REQUEST", "รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง"))
		return
	}

	var name, phoneRaw, settingsRaw, stapleRaw string
	var askDiscount bool
	type stagedFile struct {
		name     string
		mimeType string
		key      string
		size     int64
	}
	var staged []stagedFile
	cleanupStaged := func() {
		for _, f := range staged {
			_ = s.Files.Delete(f.key)
		}
	}

	token, err := pkgauth.GenerateToken()
	if err != nil {
		s.WriteError(w, r, err)
		return
	}

	var totalBytes int64
	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			cleanupStaged()
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ไฟล์รวมกันต้องไม่เกิน %d MB", MaxOrderMB)))
				return
			}
			s.WriteError(w, r, codes.New("INVALID_REQUEST", "รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง"))
			return
		}

		switch part.FormName() {
		case "name":
			b, err := io.ReadAll(io.LimitReader(part, 1024))
			_ = part.Close()
			if err != nil {
				cleanupStaged()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			name = strings.TrimSpace(string(b))
		case "phone":
			b, err := io.ReadAll(io.LimitReader(part, 128))
			_ = part.Close()
			if err != nil {
				cleanupStaged()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			phoneRaw = string(b)
		case "askDiscount":
			b, err := io.ReadAll(io.LimitReader(part, 16))
			_ = part.Close()
			if err != nil {
				cleanupStaged()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			askDiscount = string(b) == "true"
		case "staple":
			b, err := io.ReadAll(io.LimitReader(part, 1024))
			_ = part.Close()
			if err != nil {
				cleanupStaged()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			stapleRaw = string(b)
		case "settings":
			b, err := io.ReadAll(io.LimitReader(part, 8*MB+1))
			_ = part.Close()
			if err != nil {
				cleanupStaged()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			if len(b) > 8*MB {
				cleanupStaged()
				s.WriteError(w, r, codes.New("FILE_TOO_LARGE", "ข้อมูลการตั้งค่ามีขนาดเกินกำหนด"))
				return
			}
			settingsRaw = string(b)
		case "files":
			if len(staged) >= MaxFiles {
				_ = part.Close()
				cleanupStaged()
				s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ส่งได้ไม่เกิน %d ไฟล์", MaxFiles)))
				return
			}
			head := make([]byte, 1024)
			hn, err := io.ReadFull(part, head)
			if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
				_ = part.Close()
				cleanupStaged()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			head = head[:hn]
			mimeType := storage.DetectFileType(head)
			if mimeType == "" {
				_ = part.Close()
				cleanupStaged()
				s.WriteError(w, r, codes.New("INVALID_REQUEST", fmt.Sprintf("เปิดไฟล์ %s ไม่ได้", part.FileName())))
				return
			}
			fileID := fmt.Sprintf("f%d", len(staged)+1)
			key := fmt.Sprintf("orders/%s/%s", token, fileID)
			written, err := s.Files.Save(key, io.MultiReader(bytes.NewReader(head), part), MaxFileMB*MB)
			_ = part.Close()
			if err != nil {
				cleanupStaged()
				var maxErr *http.MaxBytesError
				if errors.Is(err, storage.ErrTooLarge) {
					s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ไฟล์ต้องไม่เกิน %d MB", MaxFileMB)))
					return
				}
				if errors.As(err, &maxErr) {
					s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ไฟล์รวมกันต้องไม่เกิน %d MB", MaxOrderMB)))
					return
				}
				s.WriteError(w, r, err)
				return
			}
			totalBytes += written
			if totalBytes > MaxOrderMB*MB {
				_ = s.Files.Delete(key)
				cleanupStaged()
				s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ไฟล์รวมกันต้องไม่เกิน %d MB", MaxOrderMB)))
				return
			}
			fileName := strings.TrimSpace(part.FileName())
			if fileName == "" {
				fileName = fileID
			}
			staged = append(staged, stagedFile{
				name:     fileName,
				mimeType: mimeType,
				key:      key,
				size:     written,
			})
		default:
			_ = part.Close()
		}
	}

	phone, phoneOK := formatPhone(phoneRaw)
	var settings [][]pricing.PageSettings
	settingsErr := json.Unmarshal([]byte(settingsRaw), &settings)
	// One flag per file, in upload order.
	staple := make([]bool, len(staged))
	var stapleErr error
	if stapleRaw != "" {
		stapleErr = json.Unmarshal([]byte(stapleRaw), &staple)
	}

	v := validator.New()
	v.Must(name != "" && len([]rune(name)) <= 100, "กรอกชื่อของคุณ")
	v.Must(phoneOK, "กรอกเบอร์โทรให้ครบ 9-10 หลัก")
	v.Must(len(staged) > 0, "ข้อมูลไฟล์ไม่ครบ ลองสั่งใหม่อีกครั้ง")
	v.Must(settingsErr == nil && len(settings) == len(staged), "ข้อมูลไฟล์ไม่ครบ ลองสั่งใหม่อีกครั้ง")
	v.Must(stapleErr == nil && len(staple) == len(staged), "staple is invalid")
	if settingsErr == nil {
		for fi, pages := range settings {
			v.Mustf(len(pages) > 0, "settings[%d] must not be empty", fi)
			if fi < len(staple) && staple[fi] {
				v.Mustf(pricing.StapleSheets(pages) <= MaxStapleSheets, "เย็บมุมได้ไม่เกิน %d แผ่นต่อชุด", MaxStapleSheets)
			}
			for pi, pg := range pages {
				v.Mustf(pricing.IsValidPaper(pg.Paper), "settings[%d][%d].paper is invalid", fi, pi)
				v.Mustf(pg.Color == pricing.ColorBW || pg.Color == pricing.ColorColor, "settings[%d][%d].color is invalid", fi, pi)
				v.Mustf(pg.Sides == 1 || pg.Sides == 2, "settings[%d][%d].sides is invalid", fi, pi)
				v.Mustf(pg.Copies >= 1 && pg.Copies <= MaxCopies, "settings[%d][%d].copies is invalid", fi, pi)
				v.Mustf(!pricing.IsIDPhoto(pg.Paper) || pricing.IsValidIDPhotoCount(pg.Copies), "settings[%d][%d].copies must be 6 or full dozens", fi, pi)
				v.Mustf(pg.Photocopies >= 0 && pg.Photocopies <= MaxCopies, "settings[%d][%d].photocopies is invalid", fi, pi)
			}
		}
	}
	if err := v.Error(); err != nil {
		cleanupStaged()
		s.WriteError(w, r, err)
		return
	}

	fileJobs := make([][]pricing.PrintJob, len(staged))
	var allJobs []pricing.PrintJob
	for i, pages := range settings {
		jobs := pricing.ToJobs(pages)
		fileJobs[i] = jobs
		allJobs = append(allJobs, jobs...)
	}

	createdAt := time.Now().UTC()
	var orderID string
	err = pgctx.RunInTx(ctx, func(txctx context.Context) error {
		prices, err := apiprice.Get(txctx)
		if err != nil {
			return err
		}
		quote := pricing.ComputeQuote(allJobs, *prices, createdAt)
		quoteJSON, err := json.Marshal(quote)
		if err != nil {
			return err
		}

		if err := pgctx.QueryRow(txctx, `
			insert into orders (token, created_at, status, customer_name, customer_phone, quote, discount)
			values ($1, $2, $3, $4, $5, $6, $7)
			returning id`,
			token, createdAt, StatusAwaitingPayment, name, phone, quoteJSON,
			sql.NullString{String: DiscountRequested, Valid: askDiscount},
		).Scan(&orderID); err != nil {
			return err
		}

		for i, f := range staged {
			jobsJSON, err := json.Marshal(fileJobs[i])
			if err != nil {
				return err
			}
			if _, err := pgctx.Exec(txctx, `
				insert into order_files (order_id, id, sort_order, name, pages, mime_type, storage_key, jobs, staple)
				values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
				orderID, fmt.Sprintf("f%d", i+1), i, f.name, len(settings[i]), f.mimeType, f.key, jobsJSON, staple[i],
			); err != nil {
				return err
			}
		}

		_, err = pgctx.Exec(txctx, `
			insert into order_events (order_id, at, type)
			values ($1, $2, 'ordered')`,
			orderID, createdAt,
		)
		if err != nil || !askDiscount {
			return err
		}
		return addEvent(txctx, orderID, createdAt, "discount_requested", "")
	})
	if err != nil {
		cleanupStaged()
		s.WriteError(w, r, err)
		return
	}

	s.WriteOK(w, r, &CreateResult{Token: token})
}

type GetByTokenParams struct {
	Token string `json:"token"`
}

func (p *GetByTokenParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.Token) != "", "token is required")
	return v.Error()
}

func GetByToken(ctx context.Context, p *GetByTokenParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	var id string
	err := pgctx.QueryRow(ctx, `select id from orders where token = $1`, strings.TrimSpace(p.Token)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, codes.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	orders, err := loadOrdersByIDs(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	if len(orders) == 0 {
		return nil, codes.ErrNotFound
	}
	return &orders[0], nil
}

func (s *Service) SubmitSlip(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	r.Body = http.MaxBytesReader(w, r.Body, (MaxSlipMB+2)*MB)
	mr, err := r.MultipartReader()
	if err != nil {
		s.WriteError(w, r, codes.New("INVALID_REQUEST", "รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง"))
		return
	}

	var token, slipKey, slipMIME, seenTotalRaw string
	cleanup := func() {
		if slipKey != "" {
			_ = s.Files.Delete(slipKey)
		}
	}

	for {
		part, err := mr.NextPart()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			cleanup()
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ไฟล์ต้องไม่เกิน %d MB", MaxSlipMB)))
				return
			}
			s.WriteError(w, r, codes.New("INVALID_REQUEST", "รับข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง"))
			return
		}
		switch part.FormName() {
		case "token":
			b, err := io.ReadAll(io.LimitReader(part, 256))
			_ = part.Close()
			if err != nil {
				cleanup()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			token = strings.TrimSpace(string(b))
		case "total":
			b, err := io.ReadAll(io.LimitReader(part, 64))
			_ = part.Close()
			if err != nil {
				cleanup()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			seenTotalRaw = strings.TrimSpace(string(b))
		case "slip":
			if slipKey != "" {
				_ = part.Close()
				cleanup()
				s.WriteError(w, r, codes.New("INVALID_REQUEST", "ส่งสลิปได้ครั้งละ 1 ไฟล์"))
				return
			}
			head := make([]byte, 1024)
			hn, err := io.ReadFull(part, head)
			if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
				_ = part.Close()
				cleanup()
				s.WriteError(w, r, codes.ErrInvalid)
				return
			}
			head = head[:hn]
			mimeType := storage.DetectFileType(head)
			if mimeType != "image/jpeg" && mimeType != "image/png" {
				_ = part.Close()
				cleanup()
				s.WriteError(w, r, codes.New("INVALID_REQUEST", "สลิปต้องเป็นรูป JPG หรือ PNG"))
				return
			}
			key := fmt.Sprintf("slips/%s", uuid.NewString())
			if _, err := s.Files.Save(key, io.MultiReader(bytes.NewReader(head), part), MaxSlipMB*MB); err != nil {
				_ = part.Close()
				cleanup()
				var maxErr *http.MaxBytesError
				if errors.Is(err, storage.ErrTooLarge) || errors.As(err, &maxErr) {
					s.WriteError(w, r, codes.New("FILE_TOO_LARGE", fmt.Sprintf("ไฟล์ต้องไม่เกิน %d MB", MaxSlipMB)))
					return
				}
				s.WriteError(w, r, err)
				return
			}
			_ = part.Close()
			slipKey = key
			slipMIME = mimeType
		default:
			_ = part.Close()
		}
	}

	v := validator.New()
	v.Must(token != "", "token is required")
	v.Must(slipKey != "", "สลิปต้องเป็นรูป JPG หรือ PNG")
	seenTotal, totalErr := strconv.ParseFloat(seenTotalRaw, 64)
	v.Must(seenTotalRaw == "" || totalErr == nil, "total is invalid")
	if err := v.Error(); err != nil {
		cleanup()
		s.WriteError(w, r, err)
		return
	}

	var orderID string
	now := time.Now().UTC()
	err = pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var quoteRaw []byte
		var receiveRaw []byte
		err := pgctx.QueryRow(txctx, `
			select id, status, quote, receive
			from orders
			where token = $1
			for update`,
			token,
		).Scan(&orderID, &status, &quoteRaw, &receiveRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status != StatusAwaitingPayment && status != StatusSlipRejected {
			return codes.New("CONFLICT", "ออเดอร์นี้ส่งสลิปไปแล้ว")
		}
		purged, err := hasPurgedFiles(txctx, orderID)
		if err != nil {
			return err
		}
		if purged {
			return errFilesPurged
		}
		receive, err := parseReceive(receiveRaw)
		if err != nil {
			return err
		}
		if receive == nil {
			return codes.New("CONFLICT", "เลือกวิธีรับเอกสารก่อนจ่ายเงิน")
		}
		var quote pricing.Quote
		if err := json.Unmarshal(quoteRaw, &quote); err != nil {
			return err
		}
		if receive.paysShopForDelivery() && quote.Delivery == 0 {
			return codes.New("CONFLICT", "รอร้านแจ้งค่าส่งก่อน หรือเปลี่ยนเป็นจ่ายไรเดอร์ปลายทาง")
		}
		if seenTotalRaw != "" && seenTotal != quote.Total {
			return codes.New("CONFLICT", "ร้านปรับราคาให้แล้ว ตรวจยอดใหม่ก่อนส่งสลิป")
		}
		if _, err := pgctx.Exec(txctx, `
			update orders
			set status = $1,
			    slip_submitted_at = coalesce(slip_submitted_at, $2),
			    discount = nullif(discount, $3)
			where id = $4`,
			StatusSlipReview, now, DiscountRequested, orderID,
		); err != nil {
			return err
		}
		if _, err := pgctx.Exec(txctx, `
			insert into order_slips (order_id, storage_key, mime_type, uploaded_at)
			values ($1, $2, $3, $4)`,
			orderID, slipKey, slipMIME, now,
		); err != nil {
			return err
		}
		_, err = pgctx.Exec(txctx, `
			insert into order_events (order_id, at, type)
			values ($1, $2, 'slip_uploaded')`,
			orderID, now,
		)
		return err
	})
	if err != nil {
		cleanup()
		s.WriteError(w, r, err)
		return
	}

	orders, err := loadOrdersByIDs(ctx, []string{orderID})
	if err != nil {
		s.WriteError(w, r, err)
		return
	}
	s.WriteOK(w, r, &orders[0])
}

type ChooseReceiveParams struct {
	Token   string  `json:"token"`
	Receive Receive `json:"receive"`
}

func (p *ChooseReceiveParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.Token) != "", "token is required")
	switch p.Receive.Method {
	case "pickup":
	case "lineman", "grab":
		v.Must(p.Receive.Booking == "customer" || p.Receive.Booking == "shop", "เลือกว่าจะเรียกไรเดอร์เองหรือให้ร้านเรียก")
		if p.Receive.Booking == "shop" {
			_, phoneOK := formatPhone(p.Receive.Phone)
			v.Must(strings.TrimSpace(p.Receive.Name) != "", "กรอกชื่อผู้รับ")
			v.Must(phoneOK, "กรอกเบอร์โทรผู้รับให้ครบ 9-10 หลัก")
			v.Must(strings.TrimSpace(p.Receive.Address) != "", "กรอกที่อยู่สำหรับจัดส่ง")
			v.Must(p.Receive.PayVia == "" || p.Receive.PayVia == PayRider || p.Receive.PayVia == PayShop, "เลือกว่าจะจ่ายค่าส่งอย่างไร")
		}
	default:
		v.Must(false, "เลือกวิธีรับเอกสาร")
	}
	return v.Error()
}

func ChooseReceive(ctx context.Context, p *ChooseReceiveParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}

	var receive Receive
	if p.Receive.Method == "pickup" {
		receive = Receive{Method: "pickup"}
	} else if p.Receive.Booking == "customer" {
		receive = Receive{Method: p.Receive.Method, Booking: "customer"}
	} else {
		phone, _ := formatPhone(p.Receive.Phone)
		trim := func(s string) string {
			r := []rune(strings.TrimSpace(s))
			if len(r) > 500 {
				r = r[:500]
			}
			return string(r)
		}
		receive = Receive{
			Method:    p.Receive.Method,
			Booking:   "shop",
			Name:      trim(p.Receive.Name),
			Phone:     phone,
			Address:   trim(p.Receive.Address),
			RiderNote: trim(p.Receive.RiderNote),
			PayVia:    PayRider,
		}
		if p.Receive.PayVia == PayShop {
			receive.PayVia = PayShop
		}
	}

	receiveJSON, err := json.Marshal(receive)
	if err != nil {
		return nil, err
	}

	label := "รับหน้าร้าน"
	if receive.Method == "lineman" {
		label = "LINE MAN"
	} else if receive.Method == "grab" {
		label = "Grab"
	}
	if receive.Method != "pickup" {
		if receive.Booking == "shop" {
			label += " (ร้านเรียกให้)"
			if receive.PayVia == PayShop {
				label += " จ่ายค่าส่งรวมกับร้าน"
			}
		} else {
			label += " (ลูกค้าเรียกเอง)"
		}
	}

	token := strings.TrimSpace(p.Token)
	now := time.Now().UTC()
	var orderID string
	err = pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var previousRaw, quoteRaw []byte
		err := pgctx.QueryRow(txctx, `
			select id, status, receive, quote
			from orders
			where token = $1
			for update`,
			token,
		).Scan(&orderID, &status, &previousRaw, &quoteRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status == StatusDelivering || status == StatusDone {
			return codes.New("CONFLICT", "เปลี่ยนวิธีรับไม่ได้แล้ว ติดต่อร้านทาง LINE")
		}
		purged, err := hasPurgedFiles(txctx, orderID)
		if err != nil {
			return err
		}
		if purged {
			return errFilesPurged
		}

		previous, err := parseReceive(previousRaw)
		if err != nil {
			return err
		}
		var quote pricing.Quote
		if err := json.Unmarshal(quoteRaw, &quote); err != nil {
			return err
		}
		if status == StatusAwaitingPayment {
			// ค่าส่งที่ร้านแจ้งไว้ใช้ได้กับที่อยู่และไรเดอร์เดิมเท่านั้น
			if quote.Delivery > 0 && !previous.sameDelivery(&receive) {
				if err := saveDelivery(txctx, orderID, quoteRaw, 0); err != nil {
					return err
				}
			}
		} else if quote.Delivery > 0 {
			return codes.New("CONFLICT", "จ่ายค่าส่งรวมกับร้านแล้ว ถ้าจะเปลี่ยนวิธีรับ ติดต่อร้านทาง LINE")
		} else if receive.paysShopForDelivery() {
			return codes.New("CONFLICT", "เลือกจ่ายค่าส่งรวมกับร้านได้ก่อนส่งสลิปเท่านั้น")
		}

		if _, err := pgctx.Exec(txctx, `update orders set receive = $1 where id = $2`, receiveJSON, orderID); err != nil {
			return err
		}
		_, err = pgctx.Exec(txctx, `
			insert into order_events (order_id, at, type, note)
			values ($1, $2, 'receive_chosen', $3)`,
			orderID, now, label,
		)
		return err
	})
	if err != nil {
		return nil, err
	}

	orders, err := loadOrdersByIDs(ctx, []string{orderID})
	if err != nil {
		return nil, err
	}
	return &orders[0], nil
}

type PaginateParams struct {
	Page    int `json:"page"`
	PerPage int `json:"perPage"`
}

type SortParams struct {
	Field     string `json:"field"`
	Direction string `json:"direction"`
}

type ListParams struct {
	Statuses []string        `json:"statuses"`
	Search   string          `json:"search"`
	Paginate *PaginateParams `json:"paginate"`
	Sort     *SortParams     `json:"sort"`
}

func (p *ListParams) Valid() error {
	v := validator.New()
	for i, s := range p.Statuses {
		v.Mustf(validStatuses[s] && s != StatusAwaitingPayment, "statuses[%d] is invalid", i)
	}
	if p.Paginate != nil {
		v.Must(p.Paginate.Page >= 1, "paginate.page must be at least 1")
		v.Must(p.Paginate.PerPage >= 1 && p.Paginate.PerPage <= MaxPerPage, "paginate.perPage must be between 1 and 1000")
		if p.Paginate.Page >= 1 && p.Paginate.PerPage >= 1 && p.Paginate.PerPage <= MaxPerPage {
			v.Must(p.Paginate.Page-1 <= math.MaxInt/p.Paginate.PerPage, "paginate.page is too large")
		}
	}
	if p.Sort != nil {
		v.Must(p.Sort.Field == "listAt" || p.Sort.Field == "createdAt" || p.Sort.Field == "id", "sort.field is invalid")
		dir := strings.ToLower(p.Sort.Direction)
		v.Must(dir == "asc" || dir == "desc", "sort.direction must be asc or desc")
	}
	return v.Error()
}

type ListResult struct {
	Items   []Order `json:"items"`
	Page    int     `json:"page"`
	PerPage int     `json:"perPage"`
	Next    bool    `json:"next"`
}

func List(ctx context.Context, p *ListParams) (*ListResult, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	page := 1
	perPage := DefaultPerPage
	if p.Paginate != nil {
		page = p.Paginate.Page
		perPage = p.Paginate.PerPage
	}

	sortExpr := "coalesce(slip_submitted_at, created_at)"
	sortDesc := true
	if p.Sort != nil {
		switch p.Sort.Field {
		case "createdAt":
			sortExpr = "created_at"
		case "id":
			sortExpr = "id"
		default:
			sortExpr = "coalesce(slip_submitted_at, created_at)"
		}
		sortDesc = strings.EqualFold(p.Sort.Direction, "desc")
	}

	search := strings.TrimSpace(p.Search)
	var ids []string
	err := pgstmt.Select(func(b pgstmt.SelectStatement) {
		b.Columns("id")
		b.From("orders")
		b.Where(func(c pgstmt.Cond) {
			// Unpaid orders show up once the customer has chosen how to receive them,
			// or asked for a discount. Ones that never get paid drop off after two days.
			c.Raw(`(
				status <> 'awaiting_payment'
				or discount = 'requested'
				or (
					(discount is not null or coalesce(receive <> 'null'::jsonb, false))
					and created_at > now() - interval '2 days'
					and not exists (select 1 from order_files f where f.order_id = orders.id and f.purged_at is not null)
				)
			)`)
			if len(p.Statuses) > 0 {
				vals := make([]any, len(p.Statuses))
				for i, s := range p.Statuses {
					vals[i] = s
				}
				c.In("status", vals...)
			}
			if search != "" {
				escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(search)
				pattern := "%" + escaped + "%"
				c.And(func(a pgstmt.Cond) {
					a.Mode().Or()
					a.ILike("id", pattern)
					a.ILike("customer_name", pattern)
					a.ILike("customer_phone", pattern)
				})
			}
		})
		ob := b.OrderBy(sortExpr)
		if sortDesc {
			ob.Desc()
		} else {
			ob.Asc()
		}
		if sortExpr != "id" {
			tie := b.OrderBy("id")
			if sortDesc {
				tie.Desc()
			} else {
				tie.Asc()
			}
		}
		b.Limit(int64(perPage + 1))
		b.Offset(int64((page - 1) * perPage))
	}).IterWith(ctx, func(scan pgsql.Scanner) error {
		var id string
		if err := scan(&id); err != nil {
			return err
		}
		ids = append(ids, id)
		return nil
	})
	if err != nil {
		return nil, err
	}

	next := len(ids) > perPage
	if next {
		ids = ids[:perPage]
	}
	items, err := loadOrdersByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []Order{}
	}
	return &ListResult{
		Items:   items,
		Page:    page,
		PerPage: perPage,
		Next:    next,
	}, nil
}

type GetParams struct {
	ID string `json:"id"`
}

func (p *GetParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	return v.Error()
}

func Get(ctx context.Context, p *GetParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}
	orders, err := loadOrdersByIDs(ctx, []string{strings.TrimSpace(p.ID)})
	if err != nil {
		return nil, err
	}
	if len(orders) == 0 {
		return nil, codes.ErrNotFound
	}
	return &orders[0], nil
}

type ReviewSlipParams struct {
	ID       string `json:"id"`
	Approved bool   `json:"approved"`
	Reason   string `json:"reason"`
}

func (p *ReviewSlipParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	v.Must(p.Approved || strings.TrimSpace(p.Reason) != "", "ต้องระบุเหตุผลเมื่อสลิปไม่ผ่าน")
	return v.Error()
}

func ReviewSlip(ctx context.Context, p *ReviewSlipParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	nextStatus := StatusSlipRejected
	eventType := "slip_rejected"
	var note sql.NullString
	if p.Approved {
		nextStatus = StatusPrinting
		eventType = "slip_approved"
	} else {
		note = sql.NullString{String: strings.TrimSpace(p.Reason), Valid: true}
	}

	now := time.Now().UTC()
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		res, err := pgctx.Exec(txctx, `
			update orders
			set status = $1
			where id = $2 and status = $3`,
			nextStatus, id, StatusSlipReview,
		)
		if err != nil {
			return err
		}
		affected, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if affected == 0 {
			var exists bool
			if checkErr := pgctx.QueryRow(txctx, `select exists(select 1 from orders where id = $1)`, id).Scan(&exists); checkErr != nil {
				return checkErr
			}
			if !exists {
				return codes.ErrNotFound
			}
			return codes.New("CONFLICT", "สลิปนี้ถูกตรวจไปแล้ว")
		}
		_, err = pgctx.Exec(txctx, `
			insert into order_events (order_id, at, type, note)
			values ($1, $2, $3, $4)`,
			id, now, eventType, note,
		)
		return err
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

type AdvanceParams struct {
	ID   string `json:"id"`
	From string `json:"from"`
}

func (p *AdvanceParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	v.Must(validStatuses[p.From], "from status is invalid")
	return v.Error()
}

func Advance(ctx context.Context, p *AdvanceParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	now := time.Now().UTC()
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var status string
		var receiveRaw []byte
		err := pgctx.QueryRow(txctx, `
			select status, receive
			from orders
			where id = $1
			for update`,
			id,
		).Scan(&status, &receiveRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}
		if status != p.From {
			return codes.New("CONFLICT", "สถานะหรือวิธีรับของออเดอร์นี้เปลี่ยนไปแล้ว")
		}

		var receive *Receive
		if trimmed := bytes.TrimSpace(receiveRaw); len(trimmed) > 0 && string(trimmed) != "null" {
			var r Receive
			if err := json.Unmarshal(trimmed, &r); err != nil {
				return err
			}
			receive = &r
		}

		var next, eventType string
		switch status {
		case StatusPrinting:
			next, eventType = StatusReady, "printed"
		case StatusReady:
			if receive == nil {
				return codes.New("CONFLICT", "สถานะหรือวิธีรับของออเดอร์นี้เปลี่ยนไปแล้ว")
			}
			if receive.Method != "pickup" && receive.Booking == "shop" {
				next, eventType = StatusDelivering, "rider_called"
			} else {
				next, eventType = StatusDone, "completed"
			}
		case StatusDelivering:
			next, eventType = StatusDone, "completed"
		default:
			return codes.New("CONFLICT", "สถานะหรือวิธีรับของออเดอร์นี้เปลี่ยนไปแล้ว")
		}

		if _, err := pgctx.Exec(txctx, `
			update orders
			set status = $1
			where id = $2 and status = $3`,
			next, id, status,
		); err != nil {
			return err
		}
		_, err = pgctx.Exec(txctx, `
			insert into order_events (order_id, at, type)
			values ($1, $2, $3)`,
			id, now, eventType,
		)
		return err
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

type UndoParams struct {
	ID      string `json:"id"`
	EventAt string `json:"eventAt"`
}

func (p *UndoParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	_, err := time.Parse(time.RFC3339Nano, p.EventAt)
	v.Must(err == nil, "eventAt is invalid")
	return v.Error()
}

// Undo reverts the shop's latest action. It refuses once anything newer than
// EventAt has happened, such as the customer sending a new slip.
func Undo(ctx context.Context, p *UndoParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	eventAt, _ := time.Parse(time.RFC3339Nano, p.EventAt)
	tooLate := codes.New("CONFLICT", "ย้อนไม่ได้แล้ว ออเดอร์นี้มีความเคลื่อนไหวใหม่")
	err := pgctx.RunInTx(ctx, func(txctx context.Context) error {
		var receiveRaw, quoteRaw []byte
		err := pgctx.QueryRow(txctx, `select receive, quote from orders where id = $1 for update`, id).Scan(&receiveRaw, &quoteRaw)
		if errors.Is(err, sql.ErrNoRows) {
			return codes.ErrNotFound
		}
		if err != nil {
			return err
		}

		var at time.Time
		var eventType string
		if err := pgctx.QueryRow(txctx, `
			select at, type
			from order_events
			where order_id = $1
			order by id desc
			limit 1`,
			id,
		).Scan(&at, &eventType); err != nil {
			return err
		}
		if !at.Equal(eventAt) {
			return tooLate
		}
		purged, err := hasPurgedFiles(txctx, id)
		if err != nil {
			return err
		}
		if purged {
			return errFilesPurged
		}

		var previous string
		switch eventType {
		case "discount_agreed", "discount_declined":
			previous = StatusAwaitingPayment
			if err := saveDiscount(txctx, id, quoteRaw, DiscountRequested, 0); err != nil {
				return err
			}
		case "delivery_quoted":
			previous = StatusAwaitingPayment
			if err := saveDelivery(txctx, id, quoteRaw, 0); err != nil {
				return err
			}
		case "slip_approved", "slip_rejected":
			var hasSlip bool
			if err := pgctx.QueryRow(txctx, `select exists(select 1 from order_slips where order_id = $1 and purged_at is null)`, id).Scan(&hasSlip); err != nil {
				return err
			}
			if !hasSlip {
				return codes.New("CONFLICT", "สลิปของออเดอร์นี้หมดอายุแล้ว ย้อนกลับไม่ได้")
			}
			previous = StatusSlipReview
		case "printed":
			previous = StatusPrinting
		case "rider_called":
			previous = StatusReady
		case "completed":
			var receive Receive
			if err := json.Unmarshal(receiveRaw, &receive); err != nil {
				return err
			}
			previous = StatusReady
			if receive.Method != "pickup" && receive.Booking == "shop" {
				previous = StatusDelivering
			}
		default:
			return tooLate
		}

		if _, err := pgctx.Exec(txctx, `update orders set status = $1 where id = $2`, previous, id); err != nil {
			return err
		}
		_, err = pgctx.Exec(txctx, `
			insert into order_events (order_id, at, type)
			values ($1, $2, 'undone')`,
			id, time.Now().UTC(),
		)
		return err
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

type SetPrintedParams struct {
	ID      string `json:"id"`
	Job     string `json:"job"`
	Printed bool   `json:"printed"`
}

func (p *SetPrintedParams) Valid() error {
	v := validator.New()
	v.Must(strings.TrimSpace(p.ID) != "", "id is required")
	v.Must(p.Job != "", "job is required")
	return v.Error()
}

// SetPrinted remembers which steps are done. A key is "<fileId>:<jobIndex>" for printing
// with ":copy" or ":laminate" added for the steps after it, the same as workSteps() in app/shared/order.ts.
func SetPrinted(ctx context.Context, p *SetPrintedParams) (*Order, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	id := strings.TrimSpace(p.ID)
	orders, err := loadOrdersByIDs(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	if len(orders) == 0 {
		return nil, codes.ErrNotFound
	}
	found := false
	for _, f := range orders[0].Files {
		for i, job := range f.Jobs {
			key := fmt.Sprintf("%s:%d", f.ID, i)
			found = found || p.Job == key ||
				(job.Photocopies > 0 && p.Job == key+":copy") ||
				(job.Laminate && p.Job == key+":laminate")
		}
	}
	if !found {
		return nil, codes.New("INVALID_REQUEST", "ไม่พบรายการพิมพ์นี้")
	}

	// A single statement, so that ticking several jobs quickly cannot lose one.
	res, err := pgctx.Exec(ctx, `
		update orders
		set printed = case
			when $2::boolean then array_append(array_remove(printed, $3::text), $3::text)
			else array_remove(printed, $3::text)
		end
		where id = $1 and status = $4`,
		id, p.Printed, p.Job, StatusPrinting,
	)
	if err != nil {
		return nil, err
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return nil, err
	}
	if affected == 0 {
		return nil, codes.New("CONFLICT", "ออเดอร์นี้ไม่ได้อยู่ในขั้นปริ้นแล้ว")
	}

	orders, err = loadOrdersByIDs(ctx, []string{id})
	if err != nil {
		return nil, err
	}
	return &orders[0], nil
}

func (s *Service) ReadFile(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if _, err := pkgauth.Require(ctx); err != nil {
		s.WriteError(w, r, err)
		return
	}
	orderID := strings.TrimSpace(r.URL.Query().Get("orderId"))
	fileID := strings.TrimSpace(r.URL.Query().Get("fileId"))
	if orderID == "" || fileID == "" {
		s.WriteError(w, r, codes.Validation([]string{"orderId and fileId are required"}))
		return
	}

	var name, mimeType, key string
	err := pgctx.QueryRow(ctx, `
		select name, mime_type, storage_key
		from order_files
		where order_id = $1 and id = $2 and purged_at is null`,
		orderID, fileID,
	).Scan(&name, &mimeType, &key)
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		s.WriteError(w, r, err)
		return
	}

	download := r.URL.Query().Has("download")
	s.streamStoredFile(w, r, key, name, mimeType, download)
}

func (s *Service) ReadSlip(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	if _, err := pkgauth.Require(ctx); err != nil {
		s.WriteError(w, r, err)
		return
	}
	orderID := strings.TrimSpace(r.URL.Query().Get("orderId"))
	if orderID == "" {
		s.WriteError(w, r, codes.Validation([]string{"orderId is required"}))
		return
	}

	var mimeType, key string
	err := pgctx.QueryRow(ctx, `
		select mime_type, storage_key
		from order_slips
		where order_id = $1 and purged_at is null
		order by uploaded_at desc, id desc
		limit 1`,
		orderID,
	).Scan(&mimeType, &key)
	if errors.Is(err, sql.ErrNoRows) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		s.WriteError(w, r, err)
		return
	}

	ext := ".jpg"
	if mimeType == "image/png" {
		ext = ".png"
	}
	s.streamStoredFile(w, r, key, "slip"+ext, mimeType, false)
}

func (s *Service) streamStoredFile(w http.ResponseWriter, r *http.Request, key, filename, mimeType string, download bool) {
	f, err := s.Files.Open(key)
	if errors.Is(err, os.ErrNotExist) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		s.WriteError(w, r, err)
		return
	}
	defer f.Close()

	disposition := "inline"
	if download {
		disposition = "attachment"
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Content-Disposition", fmt.Sprintf("%s; filename*=UTF-8''%s", disposition, url.PathEscape(filename)))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if info, err := f.Stat(); err == nil {
		w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	}
	if _, _, err := mime.ParseMediaType(mimeType); err != nil {
		w.Header().Set("Content-Type", "application/octet-stream")
	}
	_, _ = io.Copy(w, f)
}

func loadOrdersByIDs(ctx context.Context, ids []string) ([]Order, error) {
	if len(ids) == 0 {
		return []Order{}, nil
	}

	byID := make(map[string]*Order, len(ids))
	rows, err := pgctx.Query(ctx, `
		select id, token, created_at, status, customer_name, customer_phone, receive, quote, printed, discount
		from orders
		where id = any($1)`,
		pq.Array(ids),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	for rows.Next() {
		var o Order
		var createdAt time.Time
		var receiveRaw, quoteRaw []byte
		if err := rows.Scan(
			&o.ID, &o.Token, &createdAt, &o.Status,
			&o.Customer.Name, &o.Customer.Phone, &receiveRaw, &quoteRaw, pq.Array(&o.Printed), &o.Discount,
		); err != nil {
			return nil, err
		}
		o.CreatedAt = createdAt.UTC().Format(time.RFC3339Nano)
		if len(receiveRaw) > 0 && string(receiveRaw) != "null" {
			var rec Receive
			if err := json.Unmarshal(receiveRaw, &rec); err != nil {
				return nil, err
			}
			o.Receive = &rec
		}
		if err := json.Unmarshal(quoteRaw, &o.Quote); err != nil {
			return nil, err
		}
		o.Files = []PrintFile{}
		o.Events = []OrderEvent{}
		byID[o.ID] = &o
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	fileRows, err := pgctx.Query(ctx, `
		select order_id, id, name, pages, jobs, staple, purged_at
		from order_files
		where order_id = any($1)
		order by order_id, sort_order asc`,
		pq.Array(ids),
	)
	if err != nil {
		return nil, err
	}
	defer fileRows.Close()

	for fileRows.Next() {
		var orderID string
		var pf PrintFile
		var jobsRaw []byte
		var purgedAt sql.NullTime
		if err := fileRows.Scan(&orderID, &pf.ID, &pf.Name, &pf.Pages, &jobsRaw, &pf.Staple, &purgedAt); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(jobsRaw, &pf.Jobs); err != nil {
			return nil, err
		}
		if purgedAt.Valid {
			formatted := purgedAt.Time.UTC().Format(time.RFC3339Nano)
			pf.PurgedAt = &formatted
		}
		if o, ok := byID[orderID]; ok {
			o.Files = append(o.Files, pf)
		}
	}
	if err := fileRows.Err(); err != nil {
		return nil, err
	}

	receiptRows, err := pgctx.Query(ctx, `
		select order_id, number, issued_at, buyer_name, buyer_address, with_delivery, tax_id, bank, receiver
		from receipts
		where order_id = any($1) and cancelled_at is null`,
		pq.Array(ids),
	)
	if err != nil {
		return nil, err
	}
	defer receiptRows.Close()

	for receiptRows.Next() {
		var orderID string
		var issuedAt time.Time
		var rc Receipt
		if err := receiptRows.Scan(
			&orderID, &rc.Number, &issuedAt, &rc.BuyerName, &rc.BuyerAddress, &rc.WithDelivery,
			&rc.TaxID, &rc.Bank, &rc.Receiver,
		); err != nil {
			return nil, err
		}
		rc.IssuedAt = issuedAt.UTC().Format(time.RFC3339Nano)
		if o, ok := byID[orderID]; ok {
			o.Receipt = &rc
		}
	}
	if err := receiptRows.Err(); err != nil {
		return nil, err
	}

	eventRows, err := pgctx.Query(ctx, `
		select order_id, at, type, note
		from order_events
		where order_id = any($1)
		order by order_id, id asc`,
		pq.Array(ids),
	)
	if err != nil {
		return nil, err
	}
	defer eventRows.Close()

	for eventRows.Next() {
		var orderID string
		var at time.Time
		var ev OrderEvent
		var note sql.NullString
		if err := eventRows.Scan(&orderID, &at, &ev.Type, &note); err != nil {
			return nil, err
		}
		ev.At = at.UTC().Format(time.RFC3339Nano)
		if note.Valid {
			ev.Note = note.String
		}
		if o, ok := byID[orderID]; ok {
			o.Events = append(o.Events, ev)
		}
	}
	if err := eventRows.Err(); err != nil {
		return nil, err
	}

	out := make([]Order, 0, len(ids))
	for _, id := range ids {
		if o, ok := byID[id]; ok {
			out = append(out, *o)
		}
	}
	return out, nil
}

func formatPhone(input string) (string, bool) {
	cleaned := strings.NewReplacer(" ", "", "-", "").Replace(strings.TrimSpace(input))
	cleaned = strings.TrimPrefix(cleaned, "+66")
	if !strings.HasPrefix(cleaned, "0") {
		if strings.HasPrefix(strings.TrimSpace(input), "+66") {
			cleaned = "0" + cleaned
		}
	}
	if reDigits10.MatchString(cleaned) {
		return cleaned[:3] + "-" + cleaned[3:6] + "-" + cleaned[6:], true
	}
	if reDigits9.MatchString(cleaned) {
		return cleaned[:2] + "-" + cleaned[2:5] + "-" + cleaned[5:], true
	}
	return "", false
}
