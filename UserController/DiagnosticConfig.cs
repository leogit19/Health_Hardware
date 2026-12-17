namespace UserController
{
    public class DiagnosticConfig
    {
        public int BenchmarkDurationMs { get; set; } = 100;
        public bool CheckGpu { get; set; } = true;
        public bool CheckRam { get; set; } = true;
        public bool CheckDisks { get; set; } = true;

        public bool RunCpuBenchmark { get; set; } = true;

        public bool CheckMotherboard { get; set; } = true;

        public bool CheckFans { get; set; } = true;

        public bool CheckNetwork { get; set; } = true;

        public bool CheckBattery { get; set; } = true;

        public bool CheckCmos { get; set; } = true;

        public bool CheckBios { get; set; } = true;
        public bool CheckCpu { get; set; } = true;
    }
}
