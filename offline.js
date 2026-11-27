/* Campus SOS — offline page retry.
 * Kept in its own file so offline.html can run under a script-src 'self' policy
 * without an inline script.
 */
document.getElementById("retry").addEventListener("click", function () {
  location.reload();
});
