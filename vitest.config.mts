import { configDefaults, defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import { fileURLToPath } from "node:url";

// 임시 계정을 만들고 지우는 테스트. 시험용 Supabase에서만 `npm run test:supabase`로 돌린다.
const supabaseTests = [
  "tests/account-delete.test.ts",
  "tests/edit-entry-db.test.ts",
  "tests/feed-search-db.test.ts",
  "tests/fixed-kind-db.test.ts",
  "tests/group-profiles.test.ts",
  "tests/group-reactions.test.ts",
  "tests/groups.test.ts",
  "tests/installment-convert-db.test.ts",
  "tests/installments.test.ts",
  "tests/notifications-db.test.ts",
  "tests/past-season-db.test.ts",
  "tests/push-cancel.test.ts",
  "tests/rls.test.ts",
];

export default defineConfig(({ mode }) => ({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    ...(mode === "supabase" ? { include: supabaseTests } : { exclude: [...configDefaults.exclude, ...supabaseTests] }),
    // .env.local values go to the test process only.
    env: loadEnv(mode, process.cwd(), ""),
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
}));
