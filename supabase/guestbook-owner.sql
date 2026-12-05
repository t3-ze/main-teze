-- 방명록: 주인 모드(비밀글 보기 · 답글 · 숨기기) + 답글
-- Supabase → SQL Editor 새 탭에 붙여넣고, 아래 '여기에-주인-비밀번호' 를 바꾼 뒤 Run.

-- 1) 답글 칸
alter table public.guestbook
  add column if not exists reply text check (char_length(reply) <= 1000),
  add column if not exists replied_at timestamptz;

-- 2) 주인 비밀번호 (암호화해서 한 줄만 저장, 방문자는 못 읽음)
create table if not exists public.gb_admin (
  id int primary key default 1 check (id = 1),
  pw_hash text not null,
  fails int not null default 0
);
alter table public.gb_admin enable row level security;
insert into public.gb_admin (pw_hash)
values (extensions.crypt('여기에-주인-비밀번호', extensions.gen_salt('bf')))
on conflict (id) do update set pw_hash = excluded.pw_hash, fails = 0;

-- 3) 주인 확인 (20번 연속 틀리면 잠김 → gb_admin 표에서 fails 를 0으로)
create or replace function public.gb_is_admin(p_pw text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare a public.gb_admin;
begin
  select * into a from public.gb_admin where id = 1;
  if not found or a.fails >= 20 then return false; end if;
  if a.pw_hash = extensions.crypt(coalesce(p_pw, ''), a.pw_hash) then
    update public.gb_admin set fails = 0 where id = 1;
    return true;
  end if;
  update public.gb_admin set fails = fails + 1 where id = 1;
  return false;
end $$;

-- 4) 방문자용 목록 (비밀글은 내용 · 답글 없이)
drop function if exists public.gb_list(int, int);
create function public.gb_list(p_offset int default 0, p_limit int default 10)
returns table (id bigint, name text, message text, secret boolean, created_at timestamptz,
               reply text, replied_at timestamptz, total bigint)
language sql stable security definer set search_path = ''
as $$
  select g.id, g.name,
         case when g.secret then null else g.message end,
         g.secret, g.created_at,
         case when g.secret then null else g.reply end,
         case when g.secret then null else g.replied_at end,
         count(*) over ()
  from public.guestbook g
  where not g.hidden
  order by g.created_at desc
  offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 50);
$$;

-- 5) 주인용 목록 (비밀글도 전부)
create or replace function public.gb_admin_list(p_pw text, p_offset int default 0, p_limit int default 10)
returns table (id bigint, name text, message text, secret boolean, created_at timestamptz,
               reply text, replied_at timestamptz, total bigint)
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.gb_is_admin(p_pw) then return; end if;
  return query
    select g.id, g.name, g.message, g.secret, g.created_at, g.reply, g.replied_at, count(*) over ()
    from public.guestbook g
    where not g.hidden
    order by g.created_at desc
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 50);
end $$;

-- 6) 비밀글 열기: 이제 내용과 답글을 함께 돌려줌
drop function if exists public.gb_reveal(bigint, text);
create function public.gb_reveal(p_id bigint, p_pw text)
returns json
language plpgsql security definer set search_path = ''
as $$
declare r public.guestbook;
begin
  select * into r from public.guestbook where id = p_id and not hidden and secret;
  if not found or r.pw_hash is null then return null; end if;
  if r.pw_fails >= 10 then raise exception 'locked'; end if;
  if r.pw_hash = extensions.crypt(p_pw, r.pw_hash) then
    update public.guestbook set pw_fails = 0 where id = p_id;
    return json_build_object('message', r.message, 'reply', r.reply, 'replied_at', r.replied_at);
  end if;
  update public.guestbook set pw_fails = pw_fails + 1 where id = p_id;
  return null;
end $$;

-- 7) 답글 달기 / 고치기 / 지우기(빈 칸)
create or replace function public.gb_reply(p_pw text, p_id bigint, p_reply text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.gb_is_admin(p_pw) then return false; end if;
  update public.guestbook
     set reply = nullif(trim(p_reply), ''),
         replied_at = case when nullif(trim(p_reply), '') is null then null else now() end
   where id = p_id;
  return found;
end $$;

-- 8) 숨기기
create or replace function public.gb_hide(p_pw text, p_id bigint)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.gb_is_admin(p_pw) then return false; end if;
  update public.guestbook set hidden = true where id = p_id;
  return found;
end $$;

-- 9) 권한: 방문자(anon)는 함수만 부를 수 있음
revoke execute on function
  public.gb_is_admin(text), public.gb_list(int, int), public.gb_admin_list(text, int, int),
  public.gb_reveal(bigint, text), public.gb_reply(text, bigint, text), public.gb_hide(text, bigint)
from public;
grant execute on function
  public.gb_is_admin(text), public.gb_list(int, int), public.gb_admin_list(text, int, int),
  public.gb_reveal(bigint, text), public.gb_reply(text, bigint, text), public.gb_hide(text, bigint)
to anon;
