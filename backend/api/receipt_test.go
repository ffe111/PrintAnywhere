package api_test

import (
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	apiorder "github.com/ffe111/PrintAnywhere/backend/api/order"
	"github.com/ffe111/PrintAnywhere/backend/pkg/pricing"
)

func (e *apiEnv) order(t *testing.T, path string, body map[string]any, token string) (apiorder.Order, string) {
	t.Helper()
	_, res := e.postJSON(t, path, body, token)
	if !res.OK {
		return apiorder.Order{}, res.Error.Code
	}
	var o apiorder.Order
	require.NoError(t, json.Unmarshal(res.Result, &o))
	return o, ""
}

func (e *apiEnv) paidOrder(t *testing.T) (token string, o apiorder.Order) {
	t.Helper()
	token, o = e.orderInReview(t)
	o, code := e.adminOrder(t, "/order.reviewSlip", map[string]any{"id": o.ID, "approved": true})
	require.Empty(t, code)
	return token, o
}

func TestReceipt(t *testing.T) {
	env := newTestEnv(t)
	year := time.Now().In(time.FixedZone("Asia/Bangkok", 7*3600)).Year() + 543
	issue := func(token string) (apiorder.Order, string) {
		return env.order(t, "/order.issueReceipt", map[string]any{"token": token, "name": "  บริษัท   ตัวอย่าง ", "address": "กรุงเทพฯ\n10900", "withDelivery": true}, "")
	}

	unpaid, _ := env.orderInReview(t)
	_, code := issue(unpaid)
	assert.Equal(t, "CONFLICT", code, "no receipt before the slip is approved")

	token, paid := env.paidOrder(t)
	assert.Nil(t, paid.Receipt)
	_, code = env.order(t, "/order.issueReceipt", map[string]any{"token": token, "name": " ", "address": "x"}, "")
	assert.Equal(t, "VALIDATION", code)
	o, code := issue(token)
	require.Empty(t, code)
	assert.Equal(t, fmt.Sprintf("%d-0001", year), o.Receipt.Number)
	assert.Equal(t, "บริษัท ตัวอย่าง", o.Receipt.BuyerName)
	assert.Equal(t, "กรุงเทพฯ 10900", o.Receipt.BuyerAddress)
	assert.Empty(t, o.Receipt.TaxID)
	_, code = issue(token)
	assert.Equal(t, "CONFLICT", code, "one receipt per order")

	// ใบที่ออกแล้วไม่เปลี่ยนตามการตั้งค่า ใบใหม่ได้เลขใหม่
	_, code = env.order(t, "/order.cancelReceipt", map[string]any{"id": o.ID}, "")
	assert.Equal(t, "UNAUTHORIZED", code)
	_, res := env.postJSON(t, "/receipt.saveSettings", map[string]any{"taxId": "123", "bank": "", "receiver": ""}, env.token)
	assert.Equal(t, "VALIDATION", res.Error.Code)
	_, res = env.postJSON(t, "/receipt.saveSettings", map[string]any{"taxId": "0-1234-56789-01-2", "bank": "ธนาคาร", "receiver": "ผู้รับ"}, env.token)
	require.True(t, res.OK, "err=%v", res.Error)
	o, code = env.order(t, "/order.getByToken", map[string]any{"token": token}, "")
	require.Empty(t, code)
	assert.Empty(t, o.Receipt.TaxID)
	o, code = env.adminOrder(t, "/order.cancelReceipt", map[string]any{"id": o.ID})
	require.Empty(t, code)
	assert.Nil(t, o.Receipt)
	o, code = issue(token)
	require.Empty(t, code)
	assert.Equal(t, fmt.Sprintf("%d-0002", year), o.Receipt.Number)
	assert.Equal(t, "0123456789012", o.Receipt.TaxID)
	assert.Equal(t, "ผู้รับ", o.Receipt.Receiver)

	// ขอพร้อมกันหลายออเดอร์ เลขต้องไม่ซ้ำและไม่ข้าม
	const n = 6
	tokens := make([]string, n)
	for i := range tokens {
		tokens[i], _ = env.paidOrder(t)
	}
	numbers := make([]string, n)
	var wg sync.WaitGroup
	for i := range tokens {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, res := env.postJSON(t, "/order.issueReceipt", map[string]any{"token": tokens[i], "name": "a", "address": "b"}, "")
			var o apiorder.Order
			if res.OK && json.Unmarshal(res.Result, &o) == nil {
				numbers[i] = o.Receipt.Number
			}
		}()
	}
	wg.Wait()
	var want []string
	for i := range n {
		want = append(want, fmt.Sprintf("%d-%04d", year, i+3))
	}
	assert.ElementsMatch(t, want, numbers)
}

func TestDeliveryFee(t *testing.T) {
	env := newTestEnv(t)
	page := pricing.PageSettings{Paper: pricing.PaperA4, Color: pricing.ColorBW, Sides: 1, Copies: 10}
	token := env.createOrder(t, "ส่ง", "0800000001", [][]pricing.PageSettings{{page}}, samplePDF, "a.pdf")
	receive := func(payVia, address string) map[string]any {
		return map[string]any{"token": token, "receive": map[string]any{
			"method": "grab", "booking": "shop", "name": "ผู้รับ", "phone": "0812345678", "address": address, "payVia": payVia,
		}}
	}
	slip := func(total string) string {
		_, res := env.postMultipart(t, "/order.submitSlip", map[string]string{"token": token, "total": total}, []struct {
			field, name string
			data        []byte
		}{{"slip", "slip.png", samplePNG}})
		if res.OK {
			return ""
		}
		return res.Error.Code
	}

	o, code := env.order(t, "/order.chooseReceive", receive("rider", "บ้าน"), "")
	require.Empty(t, code)
	_, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 45})
	assert.Equal(t, "CONFLICT", code, "the customer pays the rider")
	_, code = env.order(t, "/order.chooseReceive", receive("free", "บ้าน"), "")
	assert.Equal(t, "VALIDATION", code)

	// จ่ายรวมกับร้าน ต้องรอค่าส่งก่อน
	_, code = env.order(t, "/order.chooseReceive", receive("shop", "บ้าน"), "")
	require.Empty(t, code)
	assert.Equal(t, "CONFLICT", slip("50"))
	_, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 0})
	assert.Equal(t, "VALIDATION", code)
	o, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 45})
	require.Empty(t, code)
	assert.Equal(t, 95.0, o.Quote.Total)

	// ส่วนลดคิดจากค่างาน ไม่แตะค่าส่ง และย้อนกลับได้
	_, code = env.order(t, "/order.requestDiscount", map[string]any{"token": token, "requested": true}, "")
	require.Empty(t, code)
	_, code = env.adminOrder(t, "/order.setDiscount", map[string]any{"id": o.ID, "total": 60})
	assert.Equal(t, "INVALID_REQUEST", code, "60 is above the 50 baht of printing")
	o, code = env.adminOrder(t, "/order.setDiscount", map[string]any{"id": o.ID, "total": 40})
	require.Empty(t, code)
	assert.Equal(t, 85.0, o.Quote.Total)
	assert.Equal(t, 10.0, o.Quote.Discount)
	o, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 60})
	require.Empty(t, code)
	assert.Equal(t, 100.0, o.Quote.Total)
	o, code = env.adminOrder(t, "/order.undo", map[string]any{"id": o.ID, "eventAt": lastAt(o)})
	require.Empty(t, code)
	assert.Equal(t, 40.0, o.Quote.Total)
	assert.Zero(t, o.Quote.Delivery)

	// ที่อยู่เดิมค่าส่งเดิม ที่อยู่ใหม่ต้องถามใหม่
	_, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 45})
	require.Empty(t, code)
	o, _ = env.order(t, "/order.chooseReceive", receive("shop", "บ้าน"), "")
	assert.Equal(t, 45.0, o.Quote.Delivery)
	o, _ = env.order(t, "/order.chooseReceive", receive("shop", "ที่ทำงาน"), "")
	assert.Zero(t, o.Quote.Delivery)
	assert.Equal(t, 40.0, o.Quote.Total)
	_, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 70})
	require.Empty(t, code)
	assert.Equal(t, "CONFLICT", slip("40"), "stale total")
	require.Empty(t, slip("110"))

	// จ่ายแล้วเปลี่ยนวิธีรับเองไม่ได้
	_, code = env.order(t, "/order.chooseReceive", receive("rider", "ที่ทำงาน"), "")
	assert.Equal(t, "CONFLICT", code)
	_, code = env.adminOrder(t, "/order.setDelivery", map[string]any{"id": o.ID, "fee": 10})
	assert.Equal(t, "CONFLICT", code)
}

func TestDeliveryFeeAfterPayment(t *testing.T) {
	env := newTestEnv(t)
	token, _ := env.orderInReview(t)
	body := map[string]any{"token": token, "receive": map[string]any{
		"method": "lineman", "booking": "shop", "name": "ผู้รับ", "phone": "0812345678", "address": "บ้าน", "payVia": "shop",
	}}
	_, code := env.order(t, "/order.chooseReceive", body, "")
	assert.Equal(t, "CONFLICT", code, "a fee cannot be added after paying")
	delete(body["receive"].(map[string]any), "payVia")
	o, code := env.order(t, "/order.chooseReceive", body, "")
	require.Empty(t, code)
	assert.Equal(t, "rider", o.Receive.PayVia)
}
