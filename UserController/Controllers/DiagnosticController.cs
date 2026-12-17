using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using System;
using System.Collections.Generic;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading.Tasks;

namespace UserController.Controllers;

[ApiController]
[Route("api/[controller]")]
public class DiagnosticController : ControllerBase
{
    private readonly IConfiguration _config;
    private static readonly HttpClient _httpClient = new HttpClient();

    public DiagnosticController(IConfiguration config)
    {
        _config = config;
    }

    // GET: scanează totul cu configurația implicită
    [HttpGet]
    public async Task<ActionResult<HardwareReport>> GetReport()
    {
        var report = HardWareDiagnostics.GetDiagnostics();
        await SaveToSupabaseAsync(report);
        return Ok(report);
    }

    // POST: scanează selectiv în funcție de configurația transmisă din frontend
    [HttpPost]
    public async Task<ActionResult<HardwareReport>> GetCustomReport([FromBody] DiagnosticConfig config)
    {
        var report = HardWareDiagnostics.GetDiagnostics(config);
        await SaveToSupabaseAsync(report);
        return Ok(report);
    }

    // Citirea este blocată pentru utilizatori prin RLS; rapoartele se văd doar în panoul tău Supabase
    [HttpGet("all")]
    public ActionResult<List<HardwareReport>> GetAllReports()
    {
        return Ok(new List<HardwareReport>());
    }

    private async Task SaveToSupabaseAsync(HardwareReport report)
    {
        try
        {
            var supabaseUrl = _config["Supabase:Url"]?.TrimEnd('/');
            var publishableKey = _config["Supabase:PublishableKey"];

            if (string.IsNullOrEmpty(supabaseUrl) || string.IsNullOrEmpty(publishableKey))
                return;

            var endpoint = $"{supabaseUrl}/rest/v1/HardwareReports";

            var payload = new
            {
                MachineName = report.MachineName,
                ScanDate = report.ScanDate.ToString("yyyy-MM--ddTHH:mm:ss.ffff"),
                ReportData = report
            };

            string json = JsonSerializer.Serialize(payload);
            using var request = new HttpRequestMessage(HttpMethod.Post, endpoint);
            request.Headers.Add("apikey", publishableKey);
            request.Headers.Add("Prefer", "return=minimal");
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");

            var response = await _httpClient.SendAsync(request);
            if (!response.IsSuccessStatusCode)
            {
                string errorBody = await response.Content.ReadAsStringAsync();
                Console.WriteLine($"[Supabase Error {(int)response.StatusCode}]: {errorBody}");
            }
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[Supabase Network Error]: {ex.Message}");
        }
    }
}