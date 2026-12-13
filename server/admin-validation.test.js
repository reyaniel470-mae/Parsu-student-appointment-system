import test from "node:test";
import assert from "node:assert/strict";
import { validateOfficePayload, validateServicePayload } from "./admin-validation.js";

test("office edits reject blank names and accept trimmed values", () => {
  assert.ok(
    validateOfficePayload({
      office_code: "REG",
      office_name: " ",
      location: "Main",
      description: "Office",
    }).errors.length,
  );
  const result = validateOfficePayload({
    office_code: " reg ",
    office_name: " Registrar ",
    location: " Main ",
    description: " Records office ",
  });
  assert.deepEqual(result.errors, []);
  assert.equal(result.value.officeCode, "REG");
  assert.equal(result.value.officeName, "Registrar");
});

test("service edits reject blank names and invalid office references", () => {
  const invalid = validateServicePayload({
    office_id: "",
    service_code: "REG-1",
    service_name: "",
    description: "Records",
  });
  assert.ok(invalid.errors.some((error) => error.includes("Service name")));
  assert.ok(invalid.errors.some((error) => error.includes("Choose an office")));

  const valid = validateServicePayload({
    office_id: 1,
    service_code: "reg-enr",
    service_name: " Enrollment ",
    description: "Enrollment records",
    audience: "",
  });
  assert.deepEqual(valid.errors, []);
  assert.equal(valid.value.serviceCode, "REG-ENR");
  assert.equal(valid.value.audience, "All students");
});
