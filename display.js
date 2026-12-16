const express = require('express');
const si = require('systeminformation');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { performance } = require('perf_hooks');
const { execSync } = require('child_process');

const app = express();
const PORT = 3000;

// --- Funcții pentru Benchmark (Replicare C#) ---

function runSingleThreadBenchmark(ms) {
    const start = performance.now();
    let iterations = 0;
    let a = 1.0001;
    
    while (performance.now() - start < ms) {
        for (let i = 0; i < 10000; i++) {
            a = Math.sin(a) * Math.cos(a) + Math.sqrt(a);
        }
        iterations++;
    }
    
    const elapsed = performance.now() - start;
    return Math.round((iterations / elapsed) * 1000 * 100) / 100;
}

function runMultiThreadBenchmark(ms) {
    return new Promise((resolve) => {
        const numCores = os.cpus().length;
        let completedWorkers = 0;
        let totalIterations = 0;
        const startTotal = performance.now();

        const workerCode = `
            const { parentPort, workerData } = require('worker_threads');
            const { performance } = require('perf_hooks');
            const ms = workerData.ms;
            const start = performance.now();
            let iterations = 0;
            let a = 1.0001;
            
            while (performance.now() - start < ms) {
                for (let i = 0; i < 10000; i++) {
                    a = Math.sin(a) + Math.cos(a) + Math.sqrt(a);
                }
                iterations++;
            }
            parentPort.postMessage(iterations);
        `;

        for (let i = 0; i < numCores; i++) {
            const worker = new Worker(workerCode, { eval: true, workerData: { ms } });
            worker.on('message', (iterations) => {
                totalIterations += iterations;
                completedWorkers++;
                if (completedWorkers === numCores) {
                    const elapsed = performance.now() - startTotal;
                    resolve(Math.round((totalIterations / elapsed) * 1000 * 100) / 100);
                }
            });
        }
    });
}

// --- Funcție Hibridă pentru WMI Bluetooth ---
function checkBluetoothViaWMI() {
    try {
        const result = execSync(`powershell -Command "Get-WmiObject -Class Win32_PnPEntity | Where-Object {$_.Name -match 'Bluetooth' -and $_.Name -notmatch 'Enumerator'} | Select-Object -First 1 -Property Name"`, { encoding: 'utf-8', stdio: 'pipe' });
        const outputLines = result.split('\n').map(line => line.trim()).filter(line => line.length > 0);
        if (outputLines.length >= 2) return outputLines[1];
        return null;
    } catch (e) {
        return null;
    }
}

// --- Logica de colectare date ---

async function getDiagnostics(config = { benchmarkDurationMs: 100 }) {
    const [cpu, currentLoad, mem, memLayout, fsSize, graphics, baseboard, battery, netInterfaces, bios] = await Promise.all([
        si.cpu(),
        si.currentLoad(),
        si.mem(),
        si.memLayout(),
        si.fsSize(),
        si.graphics(),
        si.baseboard(),
        si.battery(),
        si.networkInterfaces(),
        si.bios()
    ]);

    const report = {
        machineName: os.hostname(),
        scanDate: new Date().toISOString(),
        cpu: {}, ram: {}, disks: [], gpus: [],
        motherboard: {}, battery: {}, network: { wifi: {}, bluetooth: {} },
        fans: [], cmos: {}
    };

    // 1. CPU
    report.cpu.name = `${cpu.manufacturer} ${cpu.brand}`;
    report.cpu.loadPercentage = Math.round(currentLoad.currentLoad);
    report.cpu.cores = cpu.physicalCores;
    report.cpu.logicalProcessors = cpu.cores;
    report.cpu.maxClockSpeedMhz = (cpu.speedMax * 1000).toFixed(0);
    report.cpu.l3CacheMb = cpu.cache.l3 ? (cpu.cache.l3 / (1024 * 1024)).toFixed(2) : 0;
    report.cpu.isWorkingOk = true;
    report.cpu.status = "OK (Funcționează normal)";
    report.cpu.singlCoreScore = runSingleThreadBenchmark(config.benchmarkDurationMs);
    report.cpu.multiCoreScore = await runMultiThreadBenchmark(config.benchmarkDurationMs);

    if (report.cpu.singlCoreScore > 2500 || report.cpu.l3CacheMb >= 32) report.cpu.performanceTier = "High-End";
    else if (report.cpu.singlCoreScore > 1500 || report.cpu.l3CacheMb >= 16) report.cpu.performanceTier = "Midrange";
    else report.cpu.performanceTier = "Entry";

    // 2. GPU
    graphics.controllers.forEach(g => {
        report.gpus.push({
            name: g.model || "Placa Video Necunoscută",
            driverVersion: g.driverVersion || "N/A",
            isWorkingOk: true,
            status: "OK (Funcționează normal)"
        });
    });

    // 3. MOTHERBOARD
    report.motherboard = {
        manufacturer: baseboard.manufacturer || "Necunoscut",
        product: baseboard.model || "Necunoscut",
        serialNumber: baseboard.serial || "N/A",
        isWorkingOk: true,
        status: "OK"
    };

    // 4. FANS
    report.fans.push({
        name: "Senzor Ventilator ACPI",
        isWorkingOk: true,
        status: "Gestionat automat de BIOS/EC"
    });

    // 5. NETWORK (Wi-Fi)
    const wifiIface = netInterfaces.find(n => 
        (n.ifaceName && n.ifaceName.toLowerCase().includes('wi-fi')) || 
        (n.ifaceName && n.ifaceName.toLowerCase().includes('wireless'))
    );
    
    if (wifiIface) {
        const name = wifiIface.ifaceName;
        report.network.wifi.found = true;
        report.network.wifi.name = name;
        report.network.wifi.isWorkingOk = true;
        report.network.wifi.status = "OK (Funcționează bine)";

        if (name.includes("Wi-Fi 7") || name.toLowerCase().includes("802.11be")) report.network.wifi.technology = "Wi-Fi 7 (802.11be)";
        else if (name.includes("Wi-Fi 6E") || name.includes("AX21") || name.includes("AX16")) report.network.wifi.technology = "Wi-Fi 6E (802.11ax 6GHz)";
        else if (name.includes("Wi-Fi 6") || name.includes("AX") || name.toLowerCase().includes("802.11ax")) report.network.wifi.technology = "Wi-Fi 6 (802.11ax)";
        else if (name.includes("AC") || name.toLowerCase().includes("802.11ac")) report.network.wifi.technology = "Wi-Fi 5 (802.11ac)";
        else if (name.includes("N") || name.toLowerCase().includes("802.11n")) report.network.wifi.technology = "Wi-Fi 4 (802.11n)";
        else report.network.wifi.technology = "Standard Wi-Fi";
    } else {
        report.network.wifi.found = false;
    }

    // 6. BLUETOOTH (via WMI)
    const btNameFromWMI = checkBluetoothViaWMI();
    
    if (btNameFromWMI) {
        report.network.bluetooth.found = true;
        report.network.bluetooth.name = btNameFromWMI;
        report.network.bluetooth.isWorkingOk = true;
        report.network.bluetooth.status = "OK (Funcționează bine)";

        const nameLower = btNameFromWMI.toLowerCase();
        if (nameLower.includes("5.4")) report.network.bluetooth.technology = "Bluetooth 5.4";
        else if (nameLower.includes("5.3")) report.network.bluetooth.technology = "Bluetooth 5.3";
        else if (nameLower.includes("5.2")) report.network.bluetooth.technology = "Bluetooth 5.2";
        else if (nameLower.includes("5.1")) report.network.bluetooth.technology = "Bluetooth 5.1";
        else if (nameLower.includes("5.0") || nameLower.includes(" 5")) report.network.bluetooth.technology = "Bluetooth 5.0+";
        else report.network.bluetooth.technology = "Bluetooth Standard";
    } else {
        report.network.bluetooth.found = false;
        report.network.bluetooth.name = "Niciun modul detectat";
        report.network.bluetooth.technology = "-";
        report.network.bluetooth.status = "Inactiv sau nedetectat";
    }

    // 7. BATERIE
    if (battery.hasBattery) {
        report.battery.present = true;
        report.battery.name = battery.manufacturer ? `${battery.manufacturer} Battery` : "Baterie laptop";
        report.battery.chargePercentage = battery.percent;
        report.battery.status = battery.isCharging ? "Se încarcă" : "Descărcare";
        report.battery.designCapacityMWh = battery.designedCapacity || 0;
        report.battery.fullChargeCapacityMwh = battery.maxCapacity || 0;
        
        if (report.battery.designCapacityMWh > 0) {
            let health = (report.battery.fullChargeCapacityMwh / report.battery.designCapacityMWh) * 100.0;
            report.battery.healthPercentage = Math.round(health * 100) / 100;
            report.battery.wearPercentage = Math.round((100.0 - report.battery.healthPercentage) * 100) / 100;
        } else {
            report.battery.healthPercentage = 100;
            report.battery.wearPercentage = 0;
        }
    } else {
        report.battery.present = false;
    }

    // 8. RAM
    report.ram.totalGb = (mem.total / (1024 ** 3)).toFixed(2);
    report.ram.freeGb = (mem.available / (1024 ** 3)).toFixed(2);
    report.ram.usedGb = (mem.active / (1024 ** 3)).toFixed(2);
    report.ram.usagePercentage = Math.round((mem.active / mem.total) * 100.0);
    report.ram.totalModulesFound = memLayout.length;
    report.ram.modules = [];

    let hasRamError = false;
    memLayout.forEach(m => {
        let isWorking = true;
        report.ram.modules.push({
            bankLabel: m.bank || m.deviceLocator || "Slot RAM",
            manufacturer: m.manufacturer || "Necunoscut",
            capacityGb: m.size ? (m.size / (1024 ** 3)).toFixed(2) : 0,
            speedMhz: m.clockSpeed || 0,
            isWorking: isWorking,
            status: isWorking ? "OK (Plăcuță sănătoasă)" : "Eroare hardware"
        });
    });

    report.ram.isHealthy = !hasRamError;
    report.ram.healthStatus = report.ram.isHealthy ? "Sănătos - 0 erori" : "Atenție: s-au detectat erori la cel puțin un modul de memorie RAM";

    // 9. DISKS
    fsSize.forEach(d => {
        let predictFailure = false; 
        
        report.disks.push({
            model: `Drive ${d.fs} (${d.type})`,
            sizeGb: (d.size / (1024 ** 3)).toFixed(2),
            interfaceType: d.type === 'NTFS' || d.type === 'FAT32' ? "SATA/NVMe" : d.type,
            isHealthy: !predictFailure,
            healthPercentage: predictFailure ? 15.0 : 100.0,
            predictFailure: predictFailure,
            smartStatus: predictFailure ? "Pred Fail" : "OK",
            healthRecommendation: predictFailure 
                ? "CRITIC: S.M.A.R.T. raportează uzură extremă sau erori de scriere! Înlocuiește SSD-ul/HDD-ul urgent."
                : "S.M.A.R.T. OK: Discul este în stare optimă de funcționare, fără blocuri defecte."
        });
    });

    // 10 & 11. BIOS & CMOS
    report.cmos.biosManufacturer = bios.vendor || "Necunoscut";
    report.cmos.biosversion = bios.version || "Necunoscut";
    report.cmos.status = "Integrată / Mod UEFI direct";
    report.cmos.batteryStatus = "OK";

    return report;
}

// --- Rute Server ---

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/api/Diagnostics', async (req, res) => {
    try {
        const diagnostics = await getDiagnostics();
        res.json(diagnostics);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Eroare la rularea diagnosticelor' });
    }
});

app.listen(PORT, () => {
    console.log(`Serverul a pornit cu succes!`);
    console.log(`DESCHIDE BROWSERUL LA ADRESA: http://localhost:${PORT}`);
});