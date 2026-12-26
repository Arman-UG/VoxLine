using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("VoxLine")]
[assembly: AssemblyDescription("VoxLine — Zero-Cost Voice Dictation Studio Desktop Launcher")]
[assembly: AssemblyProduct("VoxLine")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace VoxLineLauncher
{
    internal static class Program
    {
        // Replace with your custom domain if you connect one to VoxLine.
        private const string DefaultAppUrl = "https://ais-pre-ujg47iladu6q7cy2mdrgyx-717244775933.asia-northeast1.run.app/?autostart=1";

        [STAThread]
        private static int Main(string[] args)
        {
            string targetUrl = ResolveTargetUrl(args);
            if (!IsAllowedHttpUrl(targetUrl))
            {
                MessageBox.Show(
                    "Invalid VoxLine URL. Only http:// and https:// addresses are allowed.",
                    "VoxLine",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Warning
                );
                return 1;
            }

            string browserPath = FindChromiumBrowser();
            if (browserPath != null)
            {
                try
                {
                    ProcessStartInfo info = new ProcessStartInfo();
                    info.FileName = browserPath;
                    info.Arguments = "--app=\"" + targetUrl + "\" --window-size=1080,760";
                    info.UseShellExecute = false;
                    Process.Start(info);
                    return 0;
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Could not start VoxLine desktop window:\n" + ex.Message,
                        "VoxLine",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }
            }

            DialogResult choice = MessageBox.Show(
                "VoxLine live microphone dictation requires Google Chrome or Microsoft Edge.\n\nOpen VoxLine in your default browser anyway?",
                "VoxLine — Browser Required",
                MessageBoxButtons.YesNo,
                MessageBoxIcon.Information
            );

            if (choice == DialogResult.Yes)
            {
                try
                {
                    ProcessStartInfo fallback = new ProcessStartInfo();
                    fallback.FileName = targetUrl;
                    fallback.UseShellExecute = true;
                    Process.Start(fallback);
                }
                catch (Exception ex)
                {
                    MessageBox.Show(
                        "Could not open your browser:\n" + ex.Message,
                        "VoxLine",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Error
                    );
                    return 1;
                }
            }

            return 0;
        }

        private static string ResolveTargetUrl(string[] args)
        {
            if (args != null && args.Length > 0 && !string.IsNullOrWhiteSpace(args[0]))
            {
                return args[0].Trim();
            }

            string envUrl = Environment.GetEnvironmentVariable("VOXLINE_URL");
            if (!string.IsNullOrWhiteSpace(envUrl))
            {
                return envUrl.Trim();
            }

            return DefaultAppUrl;
        }

        private static bool IsAllowedHttpUrl(string value)
        {
            Uri uri;
            if (!Uri.TryCreate(value, UriKind.Absolute, out uri))
            {
                return false;
            }
            return uri.Scheme == Uri.UriSchemeHttps || uri.Scheme == Uri.UriSchemeHttp;
        }

        private static string FindChromiumBrowser()
        {
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string programFilesX86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)");
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            string[] candidates = new string[]
            {
                CombineSafe(programFiles, "Google\\Chrome\\Application\\chrome.exe"),
                CombineSafe(programFilesX86, "Google\\Chrome\\Application\\chrome.exe"),
                CombineSafe(localAppData, "Google\\Chrome\\Application\\chrome.exe"),
                CombineSafe(programFilesX86, "Microsoft\\Edge\\Application\\msedge.exe"),
                CombineSafe(programFiles, "Microsoft\\Edge\\Application\\msedge.exe")
            };

            for (int i = 0; i < candidates.Length; i++)
            {
                if (!string.IsNullOrEmpty(candidates[i]) && File.Exists(candidates[i]))
                {
                    return candidates[i];
                }
            }

            return null;
        }

        private static string CombineSafe(string root, string relative)
        {
            if (string.IsNullOrEmpty(root))
            {
                return null;
            }
            return Path.Combine(root, relative);
        }
    }
}
