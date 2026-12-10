export function ok(res, fields = {}, status = 200) {
  return res.status(status).json({ success: true, ...fields });
}

export function pageResponse(rows, { page, limit }) {
  return {
    items: rows.slice(0, limit),
    page: { number: page, limit, hasNext: rows.length > limit },
  };
}
