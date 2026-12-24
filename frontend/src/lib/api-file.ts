import { ApiError, networkError } from "./api-error";
import { getLogin } from "./auth";
import { previewError } from "./preview";
import { getSettings } from "./settings";

/** Saves a file from the API. A plain link cannot, because it would not carry the login. */
export async function downloadFile(path: string, filename: string): Promise<void> {
  const { apiUrl } = getSettings();
  const login = getLogin();
  if (apiUrl === null) throw previewError();
  if (!login) throw new ApiError(401, "invalid_login", "Sign in again to continue");
  const headers = { Authorization: `Bearer ${login.token}` };
  const response = await fetch(apiUrl + path, { headers }).catch(() => {
    throw networkError();
  });
  if (!response.ok) {
    const code = response.status === 401 ? "invalid_login" : "download_failed";
    throw new ApiError(response.status, code, "The file did not open. Please try again.");
  }
  const address = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = address;
  link.download = filename;
  link.click();
  // Freed later, because some browsers read it only after the click is over.
  setTimeout(() => URL.revokeObjectURL(address), 60_000);
}
