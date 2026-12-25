create sequence if not exists order_number_seq start with 1041;

create table admins (
	id uuid primary key,
	username text not null unique,
	password_hash text not null,
	created_at timestamptz not null default now()
);

create table admin_sessions (
	token_hash text primary key,
	admin_id uuid not null references admins (id) on delete cascade,
	created_at timestamptz not null default now(),
	expires_at timestamptz not null
);

create index admin_sessions_expires_at_idx on admin_sessions (expires_at);

create table orders (
	id text primary key default ('PA-' || nextval('order_number_seq')::text),
	token text not null unique,
	created_at timestamptz not null default now(),
	slip_submitted_at timestamptz,
	status text not null check (status in (
		'awaiting_payment',
		'slip_review',
		'slip_rejected',
		'printing',
		'ready',
		'delivering',
		'done'
	)),
	customer_name text not null,
	customer_phone text not null,
	receive jsonb,
	quote jsonb not null
);

create index orders_status_idx on orders (status);
create index orders_list_sort_idx on orders (coalesce(slip_submitted_at, created_at) desc, id desc)
	where status <> 'awaiting_payment';

create table order_files (
	order_id text not null references orders (id) on delete cascade,
	id text not null,
	sort_order int not null,
	name text not null,
	pages int not null check (pages > 0),
	mime_type text not null,
	storage_key text not null,
	jobs jsonb not null,
	primary key (order_id, id)
);

create table order_slips (
	id bigserial primary key,
	order_id text not null references orders (id) on delete cascade,
	storage_key text not null,
	mime_type text not null,
	uploaded_at timestamptz not null default now()
);

create index order_slips_order_latest_idx on order_slips (order_id, uploaded_at desc, id desc);

create table order_events (
	id bigserial primary key,
	order_id text not null references orders (id) on delete cascade,
	at timestamptz not null default now(),
	type text not null check (type in (
		'ordered',
		'slip_uploaded',
		'slip_approved',
		'slip_rejected',
		'receive_chosen',
		'printed',
		'rider_called',
		'completed'
	)),
	note text
);

create index order_events_order_id_idx on order_events (order_id, id asc);

create table prices (
	id smallint primary key check (id = 1),
	data jsonb not null,
	updated_at timestamptz not null default now()
);

insert into prices (id, data) values (
	1,
	'{
		"rates": {
			"a4-bw-single": 5,
			"a4-bw-double": 8,
			"a4-color-single": 10,
			"a4-color-double": 15,
			"a5-bw-single": 3,
			"a5-bw-double": 4,
			"a5-color-single": 5,
			"a5-color-double": 6,
			"photo-4r": 10,
			"photo-a4": 20
		},
		"a4Bulk": {
			"bw": [
				{"from": 41, "price": 4},
				{"from": 71, "price": 3.5},
				{"from": 111, "price": 3}
			],
			"color": [
				{"from": 21, "price": 9},
				{"from": 31, "price": 8},
				{"from": 51, "price": 7}
			]
		},
		"nightMinimum": 20
	}'::jsonb
) on conflict (id) do nothing;
