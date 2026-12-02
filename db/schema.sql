create table if not exists users(uid text primary key,name text not null,email text not null,phone text not null,city text,address text,lat float,lng float,
 id_type text,id_last4 text,id_photo text,verified boolean default false,is_admin boolean default false,banned boolean default false,trust int default 50,created_at timestamptz default now());
create table if not exists items(id serial primary key,owner text references users(uid),title text not null,category text,description text,condition text,photos text[],
 price_day int not null,price_week int,price_month int,deposit int default 0,city text,lat float,lng float,available boolean default true,status text default 'live',created_at timestamptz default now());
create table if not exists bookings(id serial primary key,item_id int references items(id),renter text references users(uid),owner text references users(uid),start_date date,days int,
 rent int,fee int,deposit int,status text default 'held',code text,created_at timestamptz default now(),handed_at timestamptz,closed_at timestamptz);
create table if not exists ledger(id serial primary key,booking_id int,kind text,amount int,note text,at timestamptz default now());
create table if not exists chats(id serial primary key,item_id int,renter text,owner text,unique(item_id,renter));
create table if not exists messages(id serial primary key,chat_id int references chats(id),sender text,body text,at timestamptz default now());
create table if not exists reviews(id serial primary key,booking_id int,from_uid text,to_uid text,stars int,body text,at timestamptz default now(),unique(booking_id,from_uid));
create table if not exists disputes(id serial primary key,booking_id int,raised_by text,reason text,status text default 'open',resolution text,at timestamptz default now());
create table if not exists tickets(id serial primary key,uid text,subject text,body text,reply text,status text default 'open',at timestamptz default now());
create index if not exists items_geo on items(lat,lng);
