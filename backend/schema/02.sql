alter table orders add column printed text[] not null default '{}';

alter table order_events drop constraint order_events_type_check;
alter table order_events add constraint order_events_type_check check (type in (
	'ordered',
	'slip_uploaded',
	'slip_approved',
	'slip_rejected',
	'receive_chosen',
	'printed',
	'rider_called',
	'completed',
	'undone'
));
