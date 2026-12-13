function text(value) {
  return typeof value === "string" ? value.trim() : "";
}

function activeValue(input, errors) {
  if (input.is_active === undefined) return true;
  if (typeof input.is_active !== "boolean") {
    errors.push("Active status must be true or false.");
    return false;
  }
  return input.is_active;
}

export function validateOfficePayload(input = {}) {
  const errors = [];
  const officeCode = text(input.office_code).toUpperCase();
  const officeName = text(input.office_name);
  const location = text(input.location);
  const description = text(input.description);
  const isActive = activeValue(input, errors);

  if (!/^[A-Z0-9-]{2,10}$/.test(officeCode))
    errors.push("Enter a valid office code (2–10 letters, numbers, or hyphens).");
  if (officeName.length < 2 || officeName.length > 140)
    errors.push("Office name must be 2–140 characters.");
  if (location.length < 2 || location.length > 180)
    errors.push("Location must be 2–180 characters.");
  if (description.length < 5) errors.push("Enter an office description.");

  return {
    errors,
    value: { officeCode, officeName, location, description, isActive },
  };
}

export function validateServicePayload(input = {}) {
  const errors = [];
  const officeId = Number(input.office_id);
  const serviceCode = text(input.service_code).toUpperCase();
  const serviceName = text(input.service_name);
  const description = text(input.description);
  const audience = text(input.audience) || "All students";
  const isActive = activeValue(input, errors);

  if (!Number.isSafeInteger(officeId) || officeId < 1) errors.push("Choose an office.");
  if (!/^[A-Z0-9-]{2,16}$/.test(serviceCode))
    errors.push("Enter a valid service code (2–16 letters, numbers, or hyphens).");
  if (serviceName.length < 2 || serviceName.length > 160)
    errors.push("Service name must be 2–160 characters.");
  if (description.length < 5) errors.push("Enter a service description.");
  if (audience.length > 180) errors.push("Audience must be 180 characters or fewer.");

  return {
    errors,
    value: { officeId, serviceCode, serviceName, description, audience, isActive },
  };
}
