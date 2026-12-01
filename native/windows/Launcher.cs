using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Threading;
using System.Windows.Forms;

internal static class Launcher {
    [STAThread]
    private static void Main() {
        Application.EnableVisualStyles();
        string root = AppDomain.CurrentDomain.BaseDirectory;
        string url = "http://127.0.0.1:3100";
        try {
            if (File.Exists(Path.Combine(root, "server-url.txt"))) {
                Uri remote;
                if (!Uri.TryCreate(File.ReadAllText(Path.Combine(root, "server-url.txt")).Trim(), UriKind.Absolute, out remote)
                    || remote.Scheme != "https" || remote.UserInfo != "" || remote.AbsolutePath != "/") {
                    throw new Exception("server-url.txt must contain the HTTPS origin of your hosted NEXBIZOS server.");
                }
                url = remote.GetLeftPart(UriPartial.Authority);
            } else if (!Ready(url)) {
                var start = new ProcessStartInfo(Path.Combine(root, "runtime", "node.exe"), "\"" + Path.Combine(root, "server.js") + "\"");
                start.WorkingDirectory = root;
                start.UseShellExecute = false;
                start.CreateNoWindow = true;
                var server = Process.Start(start);
                bool ready = false;
                for (int attempt = 0; attempt < 30; attempt++) {
                    Thread.Sleep(250);
                    if (server.HasExited) throw new Exception("The business server could not start. Check whether port 3100 is in use.");
                    if (Ready(url)) { ready = true; break; }
                }
                if (!ready) throw new Exception("The business server did not become ready.");
            }
            string edge = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe");
            if (!File.Exists(edge)) edge = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe");
            if (File.Exists(edge)) Process.Start(new ProcessStartInfo(edge, "--app=\"" + url + "/?mode=pos\"") {UseShellExecute = true});
            else Process.Start(new ProcessStartInfo(url + "/?mode=pos") {UseShellExecute = true});
        } catch (Exception error) {
            MessageBox.Show(error.Message, "NEXBIZOS", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }

    private static bool Ready(string url) {
        try {
            var request = (HttpWebRequest)WebRequest.Create(url + "/api/brand");
            request.Timeout = 1000;
            using (var response = request.GetResponse())
            using (var reader = new StreamReader(response.GetResponseStream())) {
                return reader.ReadToEnd().Contains("\"name\":\"NEXBIZOS\"");
            }
        } catch { return false; }
    }
}
