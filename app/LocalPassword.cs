using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

static class LocalPassword
{
    [DllImport("libargon2.so.1", CallingConvention = CallingConvention.Cdecl)]
    static extern int argon2id_hash_encoded(uint time, uint memory, uint lanes, byte[] password, nuint length, byte[] salt, nuint saltSize, nuint hashSize, byte[] encoded, nuint capacity);
    [DllImport("libargon2.so.1", CallingConvention = CallingConvention.Cdecl)]
    static extern int argon2id_verify([MarshalAs(UnmanagedType.LPUTF8Str)] string hash, byte[] password, nuint length);
    // A hash of a random secret with the same cost parameters as real hashes. Verifying
    // against it costs the same time as a real check and never succeeds.
    static readonly Lazy<string> decoy = new(() => Hash(Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))));
    internal static string Decoy => decoy.Value;
    internal static bool Valid(string password) => password.Length >= 12 && password.Length <= 128;
    internal static string Hash(string password)
    {
        var bytes = Encoding.UTF8.GetBytes(password);
        try
        {
            var encoded = new byte[160];
            if (argon2id_hash_encoded(3, 65536, 1, bytes, (nuint)bytes.Length, RandomNumberGenerator.GetBytes(16), 16, 32, encoded, 160) != 0)
                throw new InvalidOperationException("Password hashing failed.");
            return Encoding.ASCII.GetString(encoded, 0, Array.IndexOf(encoded, (byte)0));
        }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
    internal static bool Verify(string hash, string password)
    {
        if (password.Length > 128)
            return false;
        var bytes = Encoding.UTF8.GetBytes(password);
        try
        {
            return argon2id_verify(hash, bytes, (nuint)bytes.Length) == 0;
        }
        finally { CryptographicOperations.ZeroMemory(bytes); }
    }
}
