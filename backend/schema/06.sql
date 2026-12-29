-- The customer asked for each copy of this file to be stapled.
alter table order_files add column staple boolean not null default false;
