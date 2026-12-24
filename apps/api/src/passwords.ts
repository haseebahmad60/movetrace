/**
 * Passwords that attackers try first (D-451), from the public lists of the most used ones.
 * Only those with 10 or more characters: shorter ones are refused anyway. Compared without
 * capitals, spaces and signs, so "Password-123" counts as "password123".
 */
const COMMON = new Set(
  `1234567890 0123456789 0987654321 9876543210 1234567891 12345678910 123456789a a123456789
  1q2w3e4r5t 1qaz2wsx3edc 1qazxsw23edc q1w2e3r4t5 qwertyuiop qwerty12345 qwerty123456 qwerty1234
  1234qwerty 12345qwerty 123456qwerty 123qweasdzxc qweasdzxc123 qwertyuiop123 asdfghjkl123
  asdfghjklzxcvbnm zxcvbnm123 password12 password123 password1234 password12345 password123456
  passwordpassword mypassword mypassword1 mypassword123 newpassword passw0rd123 p4ssw0rd123
  administrator admin12345 admin123456 adminadmin welcome123 welcome1234 letmein123 iloveyou123
  iloveyou12 iloveyou1234 abcdefghij abcdefghijk abc1234567 abcd123456 abcdef1234 abc123456789
  pakistan123 pakistan1234 pakistan12345 football123 basketball princess123 sunshine123
  superman123 changeme123 trustno1trustno1 chess12345 chess123456 chesschess chesscom123
  checkmate123 grandmaster magnuscarlsen movetrace123 movetrace1`.split(/\s+/),
);

export function isCommonPassword(password: string): boolean {
  const plain = password.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // Up to two different characters, like "aaaaaaaaaaaa" or "1212121212".
  return COMMON.has(plain) || new Set(password).size <= 2;
}
