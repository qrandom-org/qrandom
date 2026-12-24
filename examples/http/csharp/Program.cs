// Five numbers from 1 to 100 in C# (.NET 6 or later). Set QRANDOM_KEY to your API key first.
//
//   dotnet run
using System.Text.Json;

using var http = new HttpClient();
http.DefaultRequestHeaders.Add("x-api-key", Environment.GetEnvironmentVariable("QRANDOM_KEY"));

var response = await http.GetAsync("https://www.qrandom.org/api/v1/integers?min=1&max=100&count=5");
using var answer = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
if (!response.IsSuccessStatusCode)
{
    Console.Error.WriteLine("request failed: " + answer.RootElement.GetProperty("error").GetString());
    return 1;
}

var numbers = answer.RootElement.GetProperty("result").EnumerateArray().Select(n => n.GetInt64());
Console.WriteLine("Numbers: " + string.Join(", ", numbers));
Console.WriteLine("Proof: " + answer.RootElement.GetProperty("proof").GetProperty("url").GetString());
return 0;
