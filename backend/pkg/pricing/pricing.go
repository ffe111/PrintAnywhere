package pricing

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/shopspring/decimal"
)

const (
	PaperA4      = "a4"
	PaperA5      = "a5"
	PaperPhoto4R = "photo-4r"
	PaperPhotoA4 = "photo-a4"

	ColorBW    = "bw"
	ColorColor = "color"
)

var RateKeys = []string{
	"a4-bw-single",
	"a4-bw-double",
	"a4-color-single",
	"a4-color-double",
	"a5-bw-single",
	"a5-bw-double",
	"a5-color-single",
	"a5-color-double",
	"photo-4r",
	"photo-a4",
}

var bangkokZone = time.FixedZone("Asia/Bangkok", 7*3600)

type PageSettings struct {
	Paper  string `json:"paper"`
	Color  string `json:"color"`
	Sides  int    `json:"sides"`
	Copies int    `json:"copies"`
	// Borderless fills the whole sheet. Only A4 photo paper offers it.
	Borderless bool `json:"borderless"`
}

type Sheet struct {
	Paper      string `json:"paper"`
	Color      string `json:"color"`
	Sides      int    `json:"sides"`
	Copies     int    `json:"copies"`
	Front      int    `json:"front"`
	Back       *int   `json:"back"`
	MixedColor bool   `json:"mixedColor"`
	Borderless bool   `json:"borderless"`
}

type PrintJob struct {
	PageRange string `json:"pageRange"`
	PageCount int    `json:"pageCount"`
	Paper     string `json:"paper"`
	Color     string `json:"color"`
	Sides     int    `json:"sides"`
	Copies    int    `json:"copies"`
	// Borderless is set only for A4 photo paper, and missing on orders placed before the choice existed.
	Borderless *bool `json:"borderless,omitempty"`
}

type BulkTier struct {
	From  int     `json:"from"`
	Price float64 `json:"price"`
}

type A4Bulk struct {
	BW    []BulkTier `json:"bw"`
	Color []BulkTier `json:"color"`
}

type PriceTable struct {
	Rates        map[string]float64 `json:"rates"`
	A4Bulk       A4Bulk             `json:"a4Bulk"`
	NightMinimum float64            `json:"nightMinimum"`
}

type QuoteLine struct {
	Rate      string  `json:"rate"`
	Sheets    int     `json:"sheets"`
	UnitPrice float64 `json:"unitPrice"`
	Amount    float64 `json:"amount"`
}

type Quote struct {
	Lines        []QuoteLine `json:"lines"`
	MinimumTopUp float64     `json:"minimumTopUp"`
	// Discount is what the shop took off. Total already excludes it.
	Discount float64 `json:"discount,omitempty"`
	Total    float64 `json:"total"`
}

func DefaultPrices() PriceTable {
	return PriceTable{
		Rates: map[string]float64{
			"a4-bw-single":    5,
			"a4-bw-double":    8,
			"a4-color-single": 10,
			"a4-color-double": 15,
			"a5-bw-single":    3,
			"a5-bw-double":    4,
			"a5-color-single": 5,
			"a5-color-double": 6,
			"photo-4r":        10,
			"photo-a4":        20,
		},
		A4Bulk: A4Bulk{
			BW: []BulkTier{
				{From: 41, Price: 4},
				{From: 71, Price: 3.5},
				{From: 111, Price: 3},
			},
			Color: []BulkTier{
				{From: 21, Price: 9},
				{From: 31, Price: 8},
				{From: 51, Price: 7},
			},
		},
		NightMinimum: 20,
	}
}

func IsPhoto(paper string) bool {
	return paper == PaperPhoto4R || paper == PaperPhotoA4
}

func IsValidPaper(paper string) bool {
	return paper == PaperA4 || paper == PaperA5 || paper == PaperPhoto4R || paper == PaperPhotoA4
}

func SheetCount(job PrintJob) int {
	return ((job.PageCount + job.Sides - 1) / job.Sides) * job.Copies
}

func EffectiveSettings(s PageSettings) PageSettings {
	if IsPhoto(s.Paper) {
		s.Color = ColorColor
		s.Sides = 1
	}
	s.Borderless = s.Borderless && s.Paper == PaperPhotoA4
	return s
}

func ToSheets(pages []PageSettings) []Sheet {
	sheets := make([]Sheet, 0, len(pages))
	for i := 0; i < len(pages); i++ {
		front := EffectiveSettings(pages[i])
		var back *int
		mixedColor := false
		if i+1 < len(pages) {
			next := EffectiveSettings(pages[i+1])
			if front.Sides == 2 && next.Sides == 2 && next.Paper == front.Paper && next.Copies == front.Copies {
				mixedColor = next.Color != front.Color
				b := i + 2
				back = &b
				i++
			}
		}
		color := front.Color
		if mixedColor {
			color = ColorColor
		}
		sheets = append(sheets, Sheet{
			Paper:      front.Paper,
			Color:      color,
			Sides:      front.Sides,
			Copies:     front.Copies,
			Front:      i + 1 - boolToInt(back != nil),
			Back:       back,
			MixedColor: mixedColor,
			Borderless: front.Borderless,
		})
	}
	return sheets
}

func ToJobs(pages []PageSettings) []PrintJob {
	type jobGroup struct {
		sheet Sheet
		pages []int
	}
	var groups []jobGroup
	for _, sheet := range ToSheets(pages) {
		sheetPages := []int{sheet.Front}
		if sheet.Back != nil {
			sheetPages = append(sheetPages, *sheet.Back)
		}
		idx := -1
		for i := len(groups) - 1; i >= 0; i-- {
			c := groups[i].sheet
			if c.Paper == sheet.Paper && c.Color == sheet.Color && c.Sides == sheet.Sides && c.Copies == sheet.Copies && c.Borderless == sheet.Borderless {
				idx = i
				break
			}
		}
		joins := idx >= 0 && (sheet.Sides == 1 || groups[idx].pages[len(groups[idx].pages)-1] == sheet.Front-1)
		if joins {
			groups[idx].pages = append(groups[idx].pages, sheetPages...)
		} else {
			groups = append(groups, jobGroup{sheet: sheet, pages: sheetPages})
		}
	}

	jobs := make([]PrintJob, 0, len(groups))
	for _, g := range groups {
		job := PrintJob{
			PageRange: formatRange(g.pages),
			PageCount: len(g.pages),
			Paper:     g.sheet.Paper,
			Color:     g.sheet.Color,
			Sides:     g.sheet.Sides,
			Copies:    g.sheet.Copies,
		}
		if g.sheet.Paper == PaperPhotoA4 {
			borderless := g.sheet.Borderless
			job.Borderless = &borderless
		}
		jobs = append(jobs, job)
	}
	return jobs
}

func ComputeQuote(jobs []PrintJob, prices PriceTable, placedAt time.Time) Quote {
	sheets := make(map[string]int, len(RateKeys))
	add := func(rate string, count int) {
		if count > 0 {
			sheets[rate] += count
		}
	}

	for _, job := range jobs {
		if IsPhoto(job.Paper) {
			add(job.Paper, SheetCount(job))
		} else if job.Sides == 1 {
			add(fmt.Sprintf("%s-%s-single", job.Paper, job.Color), SheetCount(job))
		} else {
			add(fmt.Sprintf("%s-%s-double", job.Paper, job.Color), (job.PageCount/2)*job.Copies)
			add(fmt.Sprintf("%s-%s-single", job.Paper, job.Color), (job.PageCount%2)*job.Copies)
		}
	}

	lines := make([]QuoteLine, 0, len(sheets))
	subtotal := decimal.Zero
	for _, rate := range RateKeys {
		count, ok := sheets[rate]
		if !ok {
			continue
		}
		unit := unitPriceFor(rate, count, prices)
		amount := unit.Mul(decimal.NewFromInt(int64(count))).Round(2)
		subtotal = subtotal.Add(amount)
		lines = append(lines, QuoteLine{
			Rate:      rate,
			Sheets:    count,
			UnitPrice: unit.Round(2).InexactFloat64(),
			Amount:    amount.InexactFloat64(),
		})
	}

	total := subtotal
	nightMin := decimal.NewFromFloat(prices.NightMinimum).Round(2)
	if subtotal.GreaterThan(decimal.Zero) && isNight(placedAt) && total.LessThan(nightMin) {
		total = nightMin
	}
	topUp := total.Sub(subtotal).Round(2)

	return Quote{
		Lines:        lines,
		MinimumTopUp: topUp.InexactFloat64(),
		Total:        total.Round(2).InexactFloat64(),
	}
}

func unitPriceFor(rate string, count int, prices PriceTable) decimal.Decimal {
	var tiers []BulkTier
	switch rate {
	case "a4-bw-single":
		tiers = prices.A4Bulk.BW
	case "a4-color-single":
		tiers = prices.A4Bulk.Color
	}
	for i := len(tiers) - 1; i >= 0; i-- {
		if count >= tiers[i].From {
			return decimal.NewFromFloat(tiers[i].Price)
		}
	}
	return decimal.NewFromFloat(prices.Rates[rate])
}

func isNight(t time.Time) bool {
	hour := t.In(bangkokZone).Hour()
	return hour >= 21 || hour < 7
}

func formatRange(pages []int) string {
	if len(pages) == 0 {
		return ""
	}
	type span struct{ from, to int }
	spans := make([]span, 0, len(pages))
	for _, p := range pages {
		if len(spans) > 0 && spans[len(spans)-1].to == p-1 {
			spans[len(spans)-1].to = p
		} else {
			spans = append(spans, span{from: p, to: p})
		}
	}
	parts := make([]string, len(spans))
	for i, s := range spans {
		if s.from == s.to {
			parts[i] = strconv.Itoa(s.from)
		} else {
			parts[i] = strconv.Itoa(s.from) + "-" + strconv.Itoa(s.to)
		}
	}
	return strings.Join(parts, ", ")
}

func IsPositivePrice(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v > 0
}

func boolToInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
