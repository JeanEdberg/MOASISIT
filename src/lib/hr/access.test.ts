import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCompanyAdmin } from "./access.ts";
import type { ViewerMode } from "./types.ts";

describe("isCompanyAdmin", () => {
  const expected: Record<ViewerMode, boolean> = {
    superadmin: true,
    rrhh: true,
    jefatura: false,
    colaborador: false,
  };

  for (const [mode, allowed] of Object.entries(expected) as [ViewerMode, boolean][]) {
    it(`${allowed ? "lets" : "blocks"} ${mode} into company-wide panels`, () => {
      assert.equal(isCompanyAdmin(mode), allowed);
    });
  }
});
