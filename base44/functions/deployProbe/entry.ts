/**
 * deployProbe
 *
 * Temporary deployment diagnostic. It exists only to establish whether a newly written backend
 * function can be deployed at all, so a deployment failure can be attributed correctly instead
 * of assumed. It reads nothing and changes nothing.
 */
Deno.serve(async () => {
  return Response.json({ ok: true, probe: 'deployProbe', at: new Date().toISOString() });
});