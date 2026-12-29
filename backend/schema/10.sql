alter table order_events drop constraint order_events_type_check;
alter table order_events add constraint order_events_type_check check (type in (
	'ordered',
	'discount_requested',
	'discount_agreed',
	'discount_declined',
	'discount_cancelled',
	'delivery_quoted',
	'slip_uploaded',
	'slip_approved',
	'slip_rejected',
	'receive_chosen',
	'printed',
	'rider_called',
	'completed',
	'receipt_issued',
	'receipt_cancelled',
	'undone'
));

-- What the shop prints on every receipt. Blank fields leave a line to fill in by hand.
create table receipt_settings (
	id smallint primary key check (id = 1),
	tax_id text not null default '',
	bank text not null default '',
	receiver text not null default ''
);
insert into receipt_settings (id) values (1);

-- One running number per Buddhist year, never reused.
create table receipt_counters (
	year int primary key,
	last int not null
);

create table receipts (
	number text primary key,
	order_id text not null references orders (id),
	issued_at timestamptz not null,
	buyer_name text not null,
	buyer_address text not null,
	with_delivery boolean not null,
	tax_id text not null,
	bank text not null,
	receiver text not null,
	cancelled_at timestamptz
);
create unique index receipts_active_order_idx on receipts (order_id) where cancelled_at is null;
