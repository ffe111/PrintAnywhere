-- null: never asked for a discount
alter table orders add column discount text check (discount in ('requested', 'agreed', 'declined'));

-- The shop also sees unpaid orders that asked for a discount.
drop index orders_list_sort_idx;
create index orders_list_sort_idx on orders (coalesce(slip_submitted_at, created_at) desc, id desc)
	where status <> 'awaiting_payment' or discount is not null;

alter table order_events drop constraint order_events_type_check;
alter table order_events add constraint order_events_type_check check (type in (
	'ordered',
	'discount_requested',
	'discount_agreed',
	'discount_declined',
	'discount_cancelled',
	'slip_uploaded',
	'slip_approved',
	'slip_rejected',
	'receive_chosen',
	'printed',
	'rider_called',
	'completed',
	'undone'
));
