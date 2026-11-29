export function GET() {
  return Response.json({ status: "ok", service: "terratrace" }, {
    headers: { "Cache-Control": "no-store" },
  });
}
