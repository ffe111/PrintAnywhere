package price

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/acoshift/pgsql/pgctx"
	"github.com/moonrhythm/validator"

	pkgauth "github.com/ffe111/PrintAnywhere/backend/pkg/auth"
	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
)

func Get(ctx context.Context) (*pricing.PriceTable, error) {
	var raw []byte
	err := pgctx.QueryRow(ctx, `select data from prices where id = 1`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, codes.ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var table pricing.PriceTable
	if err := json.Unmarshal(raw, &table); err != nil {
		return nil, err
	}
	return &table, nil
}

type SaveParams struct {
	Rates        map[string]float64 `json:"rates"`
	A4Bulk       pricing.A4Bulk     `json:"a4Bulk"`
	NightMinimum float64            `json:"nightMinimum"`
}

func (p *SaveParams) Valid() error {
	v := validator.New()
	v.Must(p.Rates != nil, "rates is required")
	for _, key := range pricing.RateKeys {
		v.Mustf(pricing.IsPositivePrice(p.Rates[key]), "rates.%s must be greater than 0", key)
	}
	v.Must(pricing.IsPositivePrice(p.NightMinimum), "nightMinimum must be greater than 0")
	v.Must(p.A4Bulk.BW != nil, "a4Bulk.bw is required")
	v.Must(p.A4Bulk.Color != nil, "a4Bulk.color is required")

	prev := 1
	for i, tier := range p.A4Bulk.BW {
		v.Mustf(pricing.IsPositivePrice(tier.Price), "a4Bulk.bw[%d].price must be greater than 0", i)
		v.Mustf(tier.From > prev, "a4Bulk.bw[%d].from must be greater than %d", i, prev)
		prev = tier.From
	}
	prev = 1
	for i, tier := range p.A4Bulk.Color {
		v.Mustf(pricing.IsPositivePrice(tier.Price), "a4Bulk.color[%d].price must be greater than 0", i)
		v.Mustf(tier.From > prev, "a4Bulk.color[%d].from must be greater than %d", i, prev)
		prev = tier.From
	}
	return v.Error()
}

func Save(ctx context.Context, p *SaveParams) (*pricing.PriceTable, error) {
	if err := p.Valid(); err != nil {
		return nil, err
	}
	if _, err := pkgauth.Require(ctx); err != nil {
		return nil, err
	}

	rates := make(map[string]float64, len(pricing.RateKeys))
	for _, key := range pricing.RateKeys {
		rates[key] = p.Rates[key]
	}
	table := pricing.PriceTable{
		Rates:        rates,
		A4Bulk:       p.A4Bulk,
		NightMinimum: p.NightMinimum,
	}
	raw, err := json.Marshal(table)
	if err != nil {
		return nil, fmt.Errorf("price: marshal: %w", err)
	}
	if _, err := pgctx.Exec(ctx, `
		insert into prices (id, data, updated_at)
		values (1, $1, now())
		on conflict (id) do update set data = excluded.data, updated_at = now()`,
		raw,
	); err != nil {
		return nil, err
	}
	return &table, nil
}
