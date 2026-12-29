-- The shop also sees unpaid orders once the customer has chosen how to receive them.
drop index orders_list_sort_idx;
create index orders_list_sort_idx on orders (coalesce(slip_submitted_at, created_at) desc, id desc)
	where status <> 'awaiting_payment' or discount is not null or receive is not null;
