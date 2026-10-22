
/**
 * Only `saveUser` survives from the PHP-era API: the profile page still
 * imports it. Everything else in this file was unreachable and reported a
 * fake success if it ever ran.
 */
export async function saveUser(values: any): Promise<{ message: string }> {
  void values;
  return { message: "User data is stored locally on this device." };
}
