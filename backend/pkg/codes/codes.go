package codes

import "errors"

type Error struct {
	Code    string   `json:"code"`
	Message string   `json:"message"`
	Items   []string `json:"items,omitempty"`
}

func (e *Error) Error() string {
	return e.Message
}

func New(code, message string) *Error {
	return &Error{Code: code, Message: message}
}

func Validation(items []string) *Error {
	return &Error{
		Code:    "VALIDATION",
		Message: "validation error",
		Items:   items,
	}
}

func Is(err error, target *Error) bool {
	var e *Error
	return errors.As(err, &e) && e.Code == target.Code
}

var (
	ErrUnauthorized       = New("UNAUTHORIZED", "กรุณาเข้าสู่ระบบก่อนใช้งาน")
	ErrInvalidCredentials = New("INVALID_CREDENTIALS", "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง")
	ErrTooManyRequests    = New("TOO_MANY_REQUESTS", "ลองเข้าสู่ระบบผิดหลายครั้ง กรุณารอสักครู่แล้วลองใหม่")
	ErrNotFound           = New("NOT_FOUND", "ไม่พบข้อมูลที่ต้องการ")
	ErrConflict           = New("CONFLICT", "สถานะของข้อมูลเปลี่ยนไปแล้ว กรุณาลองใหม่")
	ErrInvalid            = New("INVALID_REQUEST", "ข้อมูลไม่ถูกต้อง")
	ErrFileTooLarge       = New("FILE_TOO_LARGE", "ไฟล์มีขนาดเกินกำหนด")
	ErrInternal           = New("INTERNAL_SERVER_ERROR", "เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์")
)
