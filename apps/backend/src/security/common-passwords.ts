/** Password troppo comuni (≥ 10 caratteri), confrontate in minuscolo. Elenco volutamente breve: blocca i casi peggiori. */
export const COMMON_PASSWORDS: ReadonlySet<string> = new Set([
  '0123456789', '1234567890', '12345678910', '123456789a', '1111111111', '0000000000', '1234512345',
  'qwertyuiop', 'qwerty1234', 'qwerty12345', 'asdfghjkl1', '1q2w3e4r5t', 'zaq12wsxcde',
  'password12', 'password123', 'password1234', 'passw0rd123', 'passwordpassword', 'p@ssword123',
  'iloveyou12', 'iloveyou123', 'abcdefghij', 'abcd123456', 'abc1234567', 'welcome123', 'letmein123',
  'admin12345', 'administrator', 'changeme123', 'football123', 'juventus10', 'forzajuve1', 'forzanapoli',
  'forzainter', 'forzamilan', 'ciaociao123', 'tiamo12345', 'palleGirate'.toLowerCase(), 'pallegirate1',
]);
