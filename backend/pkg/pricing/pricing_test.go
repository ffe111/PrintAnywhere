package pricing_test

import (
	"testing"
	"time"

	"github.com/stretchr/testify/assert"

	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
)

func testDay(t *testing.T, clock string) time.Time {
	t.Helper()
	ts, err := time.Parse(time.RFC3339, "2026-12-25T"+clock+":00+07:00")
	assert.NoError(t, err)
	return ts
}

func makeJob(pageCount int, fn func(*pricing.PrintJob)) pricing.PrintJob {
	j := pricing.PrintJob{
		PageRange: "1",
		PageCount: pageCount,
		Paper:     pricing.PaperA4,
		Color:     pricing.ColorBW,
		Sides:     1,
		Copies:    1,
	}
	if fn != nil {
		fn(&j)
	}
	return j
}

func TestComputeQuote(t *testing.T) {
	day := testDay(t, "12:00")
	prices := pricing.DefaultPrices()

	t.Run("applies A4 BW bulk tiers to every sheet", func(t *testing.T) {
		cases := []struct {
			sheets   int
			expected float64
		}{
			{40, 200},
			{41, 164},
			{70, 280},
			{71, 248.5},
			{110, 385},
			{111, 333},
		}
		for _, tc := range cases {
			q := pricing.ComputeQuote([]pricing.PrintJob{makeJob(tc.sheets, nil)}, prices, day)
			assert.Equal(t, tc.expected, q.Total, "sheets=%d", tc.sheets)
		}
	})

	t.Run("applies A4 color bulk tiers to every sheet", func(t *testing.T) {
		cases := []struct {
			sheets   int
			expected float64
		}{
			{20, 200},
			{21, 189},
			{30, 270},
			{31, 248},
			{50, 400},
			{51, 357},
		}
		for _, tc := range cases {
			q := pricing.ComputeQuote([]pricing.PrintJob{makeJob(tc.sheets, func(j *pricing.PrintJob) {
				j.Color = pricing.ColorColor
			})}, prices, day)
			assert.Equal(t, tc.expected, q.Total, "sheets=%d", tc.sheets)
		}
	})

	t.Run("counts sheets across files and copies while keeping color separate", func(t *testing.T) {
		q1 := pricing.ComputeQuote([]pricing.PrintJob{
			makeJob(20, nil),
			makeJob(7, func(j *pricing.PrintJob) { j.Copies = 3 }),
		}, prices, day)
		assert.Equal(t, 164.0, q1.Total)

		q2 := pricing.ComputeQuote([]pricing.PrintJob{
			makeJob(40, nil),
			makeJob(20, func(j *pricing.PrintJob) { j.Color = pricing.ColorColor }),
		}, prices, day)
		assert.Equal(t, 400.0, q2.Total)
	})

	t.Run("does not discount double-sided or A5 work", func(t *testing.T) {
		q1 := pricing.ComputeQuote([]pricing.PrintJob{makeJob(200, func(j *pricing.PrintJob) {
			j.Sides = 2
		})}, prices, day)
		assert.Equal(t, 800.0, q1.Total)

		q2 := pricing.ComputeQuote([]pricing.PrintJob{makeJob(100, func(j *pricing.PrintJob) {
			j.Paper = pricing.PaperA5
		})}, prices, day)
		assert.Equal(t, 300.0, q2.Total)
	})

	t.Run("charges last sheet of odd double-sided job as single-sided", func(t *testing.T) {
		q := pricing.ComputeQuote([]pricing.PrintJob{makeJob(5, func(j *pricing.PrintJob) {
			j.Sides = 2
		})}, prices, day)
		assert.Equal(t, 21.0, q.Total)
	})

	t.Run("prices photo paper per sheet", func(t *testing.T) {
		assert.Equal(t, 30.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(3, func(j *pricing.PrintJob) {
			j.Paper = pricing.PaperPhoto4R
			j.Color = pricing.ColorColor
		})}, prices, day).Total)
		assert.Equal(t, 40.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(2, func(j *pricing.PrintJob) {
			j.Paper = pricing.PaperPhotoA4
			j.Color = pricing.ColorColor
		})}, prices, day).Total)
	})

	t.Run("raises small orders to minimum only between 21:00 and 07:00 Bangkok", func(t *testing.T) {
		assert.Equal(t, 5.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(1, nil)}, prices, testDay(t, "20:59")).Total)
		q := pricing.ComputeQuote([]pricing.PrintJob{makeJob(1, nil)}, prices, testDay(t, "21:00"))
		assert.Equal(t, 20.0, q.Total)
		assert.Equal(t, 15.0, q.MinimumTopUp)
		assert.Equal(t, 20.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(1, nil)}, prices, testDay(t, "06:59")).Total)
		assert.Equal(t, 5.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(1, nil)}, prices, testDay(t, "07:00")).Total)
		assert.Equal(t, 50.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(10, nil)}, prices, testDay(t, "23:00")).Total)
		assert.Equal(t, 0.0, pricing.ComputeQuote(nil, prices, testDay(t, "23:00")).Total)
	})
}

func TestIDPhotosAndLamination(t *testing.T) {
	day := testDay(t, "12:00")
	prices := pricing.DefaultPrices()
	total := func(fn func(*pricing.PrintJob)) float64 {
		return pricing.ComputeQuote([]pricing.PrintJob{makeJob(1, fn)}, prices, day).Total
	}
	for _, tc := range []struct {
		paper             string
		half, dozen, next float64
	}{
		{pricing.PaperID1, 70, 90, 60},
		{pricing.PaperID15, 90, 110, 80},
		{pricing.PaperID2, 110, 130, 90},
	} {
		price := func(copies int) float64 {
			return total(func(j *pricing.PrintJob) { j.Paper, j.Color, j.Copies = tc.paper, pricing.ColorColor, copies })
		}
		assert.Equal(t, []float64{tc.half, tc.dozen, tc.dozen + tc.next, tc.dozen + 2*tc.next},
			[]float64{price(6), price(12), price(24), price(36)}, tc.paper)
	}

	assert.Equal(t, 113.0, total(func(j *pricing.PrintJob) { j.Photocopies, j.Laminate = 4, true }))
	assert.Equal(t, 18.0, total(func(j *pricing.PrintJob) { j.Paper, j.Laminate = pricing.PaperA5, true }))
	assert.Equal(t, 53.0, pricing.ComputeQuote([]pricing.PrintJob{makeJob(3, func(j *pricing.PrintJob) { j.Sides, j.Laminate = 2, true })}, prices, day).Total)

	assert.True(t, pricing.IsValidIDPhotoCount(6))
	assert.True(t, pricing.IsValidIDPhotoCount(24))
	for _, count := range []int{0, 1, 7, 18} {
		assert.False(t, pricing.IsValidIDPhotoCount(count))
	}
	// Lamination is dropped where it is not offered.
	id := pricing.PageSettings{Paper: pricing.PaperID1, Color: pricing.ColorBW, Sides: 2, Copies: 6, Laminate: true}
	job := pricing.ToJobs([]pricing.PageSettings{id})[0]
	assert.False(t, job.Laminate)
	assert.Equal(t, 1, job.Sides)
}

func TestPhotocopies(t *testing.T) {
	day := testDay(t, "12:00")
	prices := pricing.DefaultPrices()
	total := func(jobs ...pricing.PrintJob) float64 { return pricing.ComputeQuote(jobs, prices, day).Total }
	photocopied := func(pages, sides, copies, photocopies int) pricing.PrintJob {
		return makeJob(pages, func(j *pricing.PrintJob) {
			j.Sides, j.Copies, j.Photocopies = sides, copies, photocopies
		})
	}

	assert.Equal(t, 13.0, total(photocopied(1, 1, 1, 4)))
	assert.Equal(t, 23.0, total(photocopied(3, 2, 1, 2)))
	assert.Equal(t, 199.0, total(makeJob(38, nil), photocopied(1, 1, 1, 2)), "photocopies do not reach the print promotion")

	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 2, Copies: 1, Photocopies: 4}
	last := page
	last.Photocopies = 0
	a5 := page
	a5.Paper = pricing.PaperA5
	jobs := pricing.ToJobs([]pricing.PageSettings{page, page, last, a5})
	if assert.Len(t, jobs, 3) {
		assert.Equal(t, "1-2", jobs[0].PageRange)
		assert.Equal(t, 4, jobs[0].Photocopies)
		assert.Zero(t, jobs[1].Photocopies)
		assert.Equal(t, 4, jobs[2].Photocopies)
	}
}

func TestBorderless(t *testing.T) {
	photo := pricing.PageSettings{Paper: pricing.PaperPhotoA4, Color: pricing.ColorBW, Sides: 2, Copies: 1}
	full := photo
	full.Borderless = true
	jobs := pricing.ToJobs([]pricing.PageSettings{photo, full, photo})
	assert.Len(t, jobs, 2)
	assert.Equal(t, "1, 3", jobs[0].PageRange)
	assert.False(t, *jobs[0].Borderless)
	assert.Equal(t, "2", jobs[1].PageRange)
	assert.True(t, *jobs[1].Borderless)

	plain := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 1, Borderless: true}
	assert.Nil(t, pricing.ToJobs([]pricing.PageSettings{plain})[0].Borderless)
}

func TestToJobs(t *testing.T) {
	makePages := func(count int, base pricing.PageSettings, changes map[int]func(*pricing.PageSettings)) []pricing.PageSettings {
		out := make([]pricing.PageSettings, count)
		for i := 0; i < count; i++ {
			s := base
			if fn, ok := changes[i+1]; ok {
				fn(&s)
			}
			out[i] = s
		}
		return out
	}

	base := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 1}

	t.Run("keeps uniform file as one job", func(t *testing.T) {
		jobs := pricing.ToJobs(makePages(10, base, nil))
		assert.Len(t, jobs, 1)
		assert.Equal(t, "1-10", jobs[0].PageRange)
		assert.Equal(t, 10, jobs[0].PageCount)
	})

	t.Run("collects non-adjacent single-sided pages with identical settings", func(t *testing.T) {
		jobs := pricing.ToJobs(makePages(6, base, map[int]func(*pricing.PageSettings){
			2: func(s *pricing.PageSettings) { s.Color = pricing.ColorColor },
			5: func(s *pricing.PageSettings) { s.Color = pricing.ColorColor },
		}))
		assert.Len(t, jobs, 2)
		assert.Equal(t, "1, 3-4, 6", jobs[0].PageRange)
		assert.Equal(t, "2, 5", jobs[1].PageRange)
	})

	t.Run("prices double-sided sheet with one color page as color", func(t *testing.T) {
		b := base
		b.Sides = 2
		settings := makePages(6, b, map[int]func(*pricing.PageSettings){
			3: func(s *pricing.PageSettings) { s.Color = pricing.ColorColor },
		})
		jobs := pricing.ToJobs(settings)
		assert.Len(t, jobs, 3)
		assert.Equal(t, "1-2", jobs[0].PageRange)
		assert.Equal(t, "3-4", jobs[1].PageRange)
		assert.Equal(t, pricing.ColorColor, jobs[1].Color)
		assert.Equal(t, "5-6", jobs[2].PageRange)

		sheets := pricing.ToSheets(settings)
		assert.False(t, sheets[0].MixedColor)
		assert.True(t, sheets[1].MixedColor)
		assert.False(t, sheets[2].MixedColor)

		q := pricing.ComputeQuote(jobs, pricing.DefaultPrices(), testDay(t, "12:00"))
		assert.Equal(t, 31.0, q.Total)
	})

	t.Run("does not merge interrupted double-sided runs", func(t *testing.T) {
		b := base
		b.Sides = 2
		jobs := pricing.ToJobs(makePages(7, b, map[int]func(*pricing.PageSettings){
			4: func(s *pricing.PageSettings) { s.Paper = pricing.PaperPhoto4R },
		}))
		assert.Len(t, jobs, 3)
		assert.Equal(t, "1-3", jobs[0].PageRange)
		assert.Equal(t, "4", jobs[1].PageRange)
		assert.Equal(t, "5-7", jobs[2].PageRange)
	})

	t.Run("does not pair pages with different copies", func(t *testing.T) {
		b := base
		b.Sides = 2
		jobs := pricing.ToJobs(makePages(2, b, map[int]func(*pricing.PageSettings){
			2: func(s *pricing.PageSettings) { s.Copies = 3 },
		}))
		assert.Len(t, jobs, 2)
		assert.Equal(t, "1", jobs[0].PageRange)
		assert.Equal(t, 1, jobs[0].Copies)
		assert.Equal(t, "2", jobs[1].PageRange)
		assert.Equal(t, 3, jobs[1].Copies)
	})

	t.Run("forces photo paper to color single-sided", func(t *testing.T) {
		b := pricing.PageSettings{Paper: pricing.PaperPhotoA4, Color: pricing.ColorBW, Sides: 2, Copies: 1}
		jobs := pricing.ToJobs(makePages(2, b, nil))
		assert.Len(t, jobs, 1)
		assert.Equal(t, pricing.ColorColor, jobs[0].Color)
		assert.Equal(t, 1, jobs[0].Sides)
	})
}
