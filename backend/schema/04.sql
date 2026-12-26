alter table order_files add column purged_at timestamptz;
alter table order_slips add column purged_at timestamptz;

create index order_files_unpurged_idx on order_files (order_id) where purged_at is null;
create index order_slips_unpurged_uploaded_at_idx on order_slips (uploaded_at) where purged_at is null;
