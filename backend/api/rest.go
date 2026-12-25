package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/acoshift/arpc/v2"
	"github.com/moonrhythm/validator"

	"github.com/ffe111/PrintAnywhere/backend/pkg/codes"
)

type okEnvelope struct {
	OK     bool `json:"ok"`
	Result any  `json:"result,omitempty"`
}

type errEnvelope struct {
	OK    bool         `json:"ok"`
	Error *codes.Error `json:"error"`
}

func NewRPCManager() *arpc.Manager {
	am := arpc.New()
	am.WrapError = wrapError
	am.Encoder = writeOK
	am.ErrorEncoder = writeError
	am.OnError(func(_ http.ResponseWriter, r *http.Request, _ any, err error) {
		var appErr *codes.Error
		if errors.As(err, &appErr) && appErr.Code != codes.ErrInternal.Code {
			return
		}
		var valErr *validator.Error
		if errors.As(err, &valErr) {
			return
		}
		var protoErr *arpc.ProtocolError
		if errors.As(err, &protoErr) {
			return
		}
		slog.Error("unhandled rpc error", "path", r.URL.Path, "error", err)
	})
	return am
}

func wrapError(err error) error {
	if err == nil {
		return nil
	}
	var valErr *validator.Error
	if errors.As(err, &valErr) {
		return codes.Validation(valErr.Strings())
	}
	var appErr *codes.Error
	if errors.As(err, &appErr) {
		return appErr
	}
	var protoErr *arpc.ProtocolError
	if errors.As(err, &protoErr) {
		return codes.New("INVALID_REQUEST", protoErr.Error())
	}
	return err
}

func writeOK(w http.ResponseWriter, _ *http.Request, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(okEnvelope{OK: true, Result: v})
}

func writeError(w http.ResponseWriter, _ *http.Request, err error) {
	err = wrapError(err)
	var appErr *codes.Error
	if !errors.As(err, &appErr) {
		slog.Error("masked internal error", "error", err)
		appErr = codes.ErrInternal
	}
	status := http.StatusOK
	if appErr.Code == "VALIDATION" {
		status = http.StatusBadRequest
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(errEnvelope{OK: false, Error: appErr})
}
