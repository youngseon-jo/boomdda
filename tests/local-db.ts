// Supabase 없이 메모리 안의 Postgres(PGlite)에 마이그레이션을 모두 적용한다. 운영 DB에 접속하지 않는다.
import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const dir = new URL("../supabase/migrations/", import.meta.url);

// 마이그레이션이 기대하는 Supabase 기본 구성 중 필요한 것만 만든다.
const supabase = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage; create schema extensions;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text, owner uuid);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as
    $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  grant usage on schema auth, storage, public to anon, authenticated, service_role;
`;

export async function localDb() {
  const db = await PGlite.create();
  await db.exec(supabase);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(new URL(file, dir), "utf8")).catch((cause) => { throw new Error(file, { cause }); });
  }
  const addUser = async (name: string) => (await db.query<{ id: string }>(
    "insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [`${name}@example.test`, { name }],
  )).rows[0].id;
  // 로그인한 사용자 권한으로 실행한다. RLS와 컬럼 권한이 그대로 적용된다.
  const as = <T>(user: string, sql: string, params: unknown[] = []) => db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [user]);
    await tx.exec("set local role authenticated");
    return (await tx.query<T>(sql, params)).rows;
  });
  return { db, addUser, as };
}
