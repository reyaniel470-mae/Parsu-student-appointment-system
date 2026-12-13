export function isAdmin(user) {
  return user?.role === "admin";
}

export function isStaff(user) {
  return user?.role === "staff";
}

export function canAccessOffice(user, officeId) {
  if (isAdmin(user)) return true;
  if (!isStaff(user)) return false;
  return (
    Number.isSafeInteger(Number(user.office_id)) &&
    Number(user.office_id) > 0 &&
    Number(user.office_id) === Number(officeId)
  );
}

export function staffOfficeFilter(user) {
  if (isAdmin(user)) return null;
  if (!isStaff(user)) return null;
  const officeId = Number(user.office_id);
  return Number.isSafeInteger(officeId) && officeId > 0 ? officeId : -1;
}
