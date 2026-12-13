import test from "node:test";
import assert from "node:assert/strict";
import { canAccessOffice, staffOfficeFilter } from "./authorization.js";

test("staff can access only their assigned office", () => {
  assert.equal(canAccessOffice({ role: "staff", office_id: 2 }, 2), true);
  assert.equal(canAccessOffice({ role: "staff", office_id: 2 }, 3), false);
  assert.equal(canAccessOffice({ role: "staff", office_id: null }, 2), false);
});

test("administrators can access every office", () => {
  assert.equal(canAccessOffice({ role: "admin", office_id: null }, 2), true);
});

test("staff office filters prevent unassigned staff from seeing records", () => {
  assert.equal(staffOfficeFilter({ role: "staff", office_id: 2 }), 2);
  assert.equal(staffOfficeFilter({ role: "staff", office_id: null }), -1);
  assert.equal(staffOfficeFilter({ role: "admin" }), null);
});
