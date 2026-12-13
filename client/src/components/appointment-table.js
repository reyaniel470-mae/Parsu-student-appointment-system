export function sortAppointmentRows(rows, sort) {
  const sortValue = (item) => {
    switch (sort.key) {
      case "student":
        return item.student_name;
      case "office":
        return `${item.office_name} ${item.service_name}`;
      case "status":
        return item.status;
      case "purpose":
        return item.purpose;
      default:
        return `${item.schedule_date || ""} ${item.start_time || ""}`;
    }
  };
  const direction = sort.direction === "asc" ? 1 : -1;

  return [...rows].sort(
    (a, b) =>
      direction *
      String(sortValue(a) || "").localeCompare(String(sortValue(b) || ""), undefined, {
        numeric: true,
        sensitivity: "base",
      }),
  );
}

export function paginateRows(rows, page, pageSize) {
  if (!Number.isInteger(pageSize) || pageSize < 1) {
    throw new RangeError("Page size must be a positive whole number.");
  }

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), pageCount);
  const startIndex = (currentPage - 1) * pageSize;

  return {
    items: rows.slice(startIndex, startIndex + pageSize),
    page: currentPage,
    pageCount,
    start: rows.length ? startIndex + 1 : 0,
    end: Math.min(startIndex + pageSize, rows.length),
  };
}
