// Reads single entries from a large remote ZIP archive via HTTP range requests.
//
// Copyright (c) 2026 Thorsten Kummerow
// Author: Thorsten Kummerow

using System.IO.Compression;
using System.Net.Http.Headers;
using System.Text;

namespace TinyBre.Prep;

/// <summary>
/// Reads single entries from a large remote ZIP via HTTP range requests without
/// downloading the whole archive. Handles Bremen's "zip inside a zip" case as long
/// as the inner zip is stored uncompressed (method 0).
/// </summary>
/// <example>
/// <code>
/// var zip = new RemoteZip(http, Lod2.Url);
/// await zip.OpenAsync();
/// var entry = zip.Entries.First(e => e.Name.EndsWith("/LoD2_32_486_5878_2_HB.gml"));
/// var bytes = await zip.ReadEntryAsync(entry);
/// </code>
/// </example>
public sealed class RemoteZip(HttpClient http, string url) {
   /// <summary>A file in the archive, from its central directory record.</summary>
   /// <param name="Name">Path inside the archive.</param>
   /// <param name="Method">Compression method: 0 = stored, 8 = deflate.</param>
   /// <param name="CompressedSize">Size of the stored data in bytes.</param>
   /// <param name="Size">Uncompressed size in bytes.</param>
   /// <param name="LocalHeaderOffset">Offset of the local file header, relative to the start of the (inner) zip.</param>
   public record Entry(string Name, int Method, long CompressedSize, long Size, long LocalHeaderOffset);

   long m_base;                       // offset of the (inner) zip within the remote file
   List<Entry> m_entries = [];

   /// <summary>The files of the archive; empty until <see cref="OpenAsync"/> has run.</summary>
   public IReadOnlyList<Entry> Entries => m_entries;

   /// <summary>
   /// Reads the central directory from the end of the remote file. If the archive consists of a
   /// single stored ZIP, the directory of that inner ZIP is read instead.
   /// </summary>
   public async Task OpenAsync() {
      var total = await LengthAsync();
      var (entries, _) = await ReadCentralDirectoryAsync(0, total);

      // Zip in zip: exactly one stored *.zip entry → read its central directory
      if (entries.Count == 1 && entries[0].Name.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) && entries[0].Method == 0) {
         var dataStart = await DataOffsetAsync(0, entries[0]);
         (m_entries, _) = await ReadCentralDirectoryAsync(dataStart, entries[0].Size);
         m_base = dataStart;
      } else {
         m_entries = entries;
      }
   }

   /// <summary>Downloads and decompresses one entry.</summary>
   /// <returns>The uncompressed content.</returns>
   /// <exception cref="NotSupportedException">The entry uses a compression method other than stored or deflate.</exception>
   /// <exception cref="InvalidDataException">The local file header is missing.</exception>
   public async Task<byte[]> ReadEntryAsync(Entry e) {
      var start = await DataOffsetAsync(m_base, e);
      var raw = await RangeAsync(start, e.CompressedSize);
      if (e.Method == 0) return raw;
      if (e.Method != 8) throw new NotSupportedException($"ZIP method {e.Method}");
      using var inflate = new DeflateStream(new MemoryStream(raw), CompressionMode.Decompress);
      using var ms = new MemoryStream((int)Math.Min(e.Size, int.MaxValue));
      await inflate.CopyToAsync(ms);
      return ms.ToArray();
   }

   async Task<long> DataOffsetAsync(long zipBase, Entry e) {
      var lh = await RangeAsync(zipBase + e.LocalHeaderOffset, 30);
      if (BitConverter.ToUInt32(lh, 0) != 0x04034b50) throw new InvalidDataException("No local file header");
      var nameLen = BitConverter.ToUInt16(lh, 26);
      var extraLen = BitConverter.ToUInt16(lh, 28);
      return zipBase + e.LocalHeaderOffset + 30 + nameLen + extraLen;
   }

   async Task<(List<Entry>, long)> ReadCentralDirectoryAsync(long zipStart, long zipLength) {
      var tailLen = Math.Min(zipLength, 66000);
      var tail = await RangeAsync(zipStart + zipLength - tailLen, tailLen);
      var eocd = -1;
      for (var i = tail.Length - 22; i >= 0; i--) {
         if (BitConverter.ToUInt32(tail, i) == 0x06054b50) { eocd = i; break; }
      }
      if (eocd < 0) throw new InvalidDataException("End of central directory not found");

      var count = BitConverter.ToUInt16(tail, eocd + 10);
      var cdSize = BitConverter.ToUInt32(tail, eocd + 12);
      var cdOffset = BitConverter.ToUInt32(tail, eocd + 16);
      var cd = await RangeAsync(zipStart + cdOffset, cdSize);

      var list = new List<Entry>(count);
      var p = 0;
      for (var i = 0; i < count; i++) {
         if (BitConverter.ToUInt32(cd, p) != 0x02014b50) throw new InvalidDataException("Central directory corrupt");
         var method = BitConverter.ToUInt16(cd, p + 10);
         var comp = BitConverter.ToUInt32(cd, p + 20);
         var size = BitConverter.ToUInt32(cd, p + 24);
         var nl = BitConverter.ToUInt16(cd, p + 28);
         var el = BitConverter.ToUInt16(cd, p + 30);
         var cl = BitConverter.ToUInt16(cd, p + 32);
         var lho = BitConverter.ToUInt32(cd, p + 42);
         var name = Encoding.UTF8.GetString(cd, p + 46, nl);
         list.Add(new Entry(name, method, comp, size, lho));
         p += 46 + nl + el + cl;
      }
      return (list, cdOffset);
   }

   async Task<long> LengthAsync() {
      using var req = new HttpRequestMessage(HttpMethod.Head, url);
      using var resp = await http.SendAsync(req);
      resp.EnsureSuccessStatusCode();
      return resp.Content.Headers.ContentLength ?? throw new InvalidOperationException("No Content-Length");
   }

   async Task<byte[]> RangeAsync(long start, long length) {
      using var req = new HttpRequestMessage(HttpMethod.Get, url);
      req.Headers.Range = new RangeHeaderValue(start, start + length - 1);
      using var resp = await http.SendAsync(req);
      if (resp.StatusCode != System.Net.HttpStatusCode.PartialContent) {
         throw new InvalidOperationException($"Server does not support range requests ({resp.StatusCode})");
      }
      return await resp.Content.ReadAsByteArrayAsync();
   }
}
