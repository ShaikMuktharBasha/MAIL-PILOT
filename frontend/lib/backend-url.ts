export function backendOrigin() {
  const privateHost = process.env.BACKEND_HOSTPORT;
  const backend = process.env.BACKEND_URL || (privateHost ? `http://${privateHost}` : "http://127.0.0.1:8000");
  return backend.replace(/\/+$/, "");
}
