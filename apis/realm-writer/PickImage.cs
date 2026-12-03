using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;

internal static class PickImage
{
    private const int Port = 47332;
    private const uint SigdnFileSysPath = 0x80058000;
    private const uint ForceFileSystem = 0x40;
    private const uint PathMustExist = 0x800;
    private const uint FileMustExist = 0x1000;
    private const uint DontAddToRecent = 0x2000000;
    private static readonly Guid ShellItemId = new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe");
    private static readonly Guid OpenDialogId = new Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7");

    [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    private static extern void SHCreateItemFromParsingName(string path, IntPtr bind, ref Guid iid, out IShellItem item);

    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(int processId);

    [STAThread]
    private static void Main()
    {
        AllowSetForegroundWindow(-1);
        string folder = Environment.GetFolderPath(Environment.SpecialFolder.Desktop);
        TcpListener listener = new TcpListener(IPAddress.Loopback, Port);
        listener.Start();
        IFileDialog dialog = CreateDialog(folder);
        Console.Out.WriteLine("ready");
        Console.Out.Flush();
        while (true)
        {
            TcpClient client = listener.AcceptTcpClient();
            string chosen = "";
            try
            {
                string request = ReadRequest(client);
                if (request.IndexOf("POST /pick", StringComparison.Ordinal) < 0)
                {
                    Reply(client, "");
                    client.Close();
                    continue;
                }
                AllowSetForegroundWindow(-1);
                chosen = Show(dialog);
                if (!string.IsNullOrEmpty(chosen))
                {
                    string parent = Path.GetDirectoryName(chosen);
                    if (!string.IsNullOrEmpty(parent))
                    {
                        folder = parent;
                    }
                }
                Reply(client, chosen ?? "");
            }
            catch (Exception error)
            {
                try
                {
                    File.AppendAllText(
                        Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "pick-image.log"),
                        DateTime.Now.ToString("s") + " " + error + Environment.NewLine);
                }
                catch
                {
                    // Logging must not hide the folder error.
                }
                try
                {
                    Reply(client, "");
                }
                catch
                {
                    // The caller already stopped waiting.
                }
            }
            finally
            {
                client.Close();
            }
        }
    }

    private static string ReadRequest(TcpClient client)
    {
        NetworkStream stream = client.GetStream();
        stream.ReadTimeout = 1000;
        byte[] buffer = new byte[2048];
        try
        {
            int read = stream.Read(buffer, 0, buffer.Length);
            if (read <= 0)
            {
                return "";
            }
            return Encoding.ASCII.GetString(buffer, 0, read);
        }
        catch
        {
            return "";
        }
    }

    private static string Show(IFileDialog dialog)
    {
        int result;
        try
        {
            result = dialog.Show(IntPtr.Zero);
        }
        catch
        {
            return "";
        }
        if (result != 0)
        {
            return "";
        }
        try
        {
            IShellItem item;
            dialog.GetResult(out item);
            IntPtr name = IntPtr.Zero;
            item.GetDisplayName(SigdnFileSysPath, out name);
            string path = Marshal.PtrToStringUni(name);
            if (name != IntPtr.Zero)
            {
                Marshal.FreeCoTaskMem(name);
            }
            return path ?? "";
        }
        catch
        {
            return "";
        }
    }

    private static IFileDialog CreateDialog(string folder)
    {
        Type type = Type.GetTypeFromCLSID(OpenDialogId);
        IFileDialog dialog = (IFileDialog)Activator.CreateInstance(type);
        COMDLG_FILTERSPEC[] filters = {
            new COMDLG_FILTERSPEC { Name = "Images", Spec = "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp" }
        };
        dialog.SetFileTypes(1, filters);
        dialog.SetFileTypeIndex(1);
        dialog.SetOptions(ForceFileSystem | PathMustExist | FileMustExist | DontAddToRecent);
        dialog.SetTitle("Choose item image");
        dialog.SetDefaultExtension("jpg");
        if (!string.IsNullOrEmpty(folder) && Directory.Exists(folder))
        {
            Guid iid = ShellItemId;
            IShellItem item;
            SHCreateItemFromParsingName(folder, IntPtr.Zero, ref iid, out item);
            dialog.SetFolder(item);
        }
        return dialog;
    }

    private static void Reply(TcpClient client, string path)
    {
        string json = "{\"path\":\"" + (path ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"") + "\"}";
        byte[] body = Encoding.UTF8.GetBytes(json);
        string header = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: " + body.Length + "\r\nConnection: close\r\n\r\n";
        byte[] head = Encoding.UTF8.GetBytes(header);
        NetworkStream stream = client.GetStream();
        stream.Write(head, 0, head.Length);
        stream.Write(body, 0, body.Length);
        stream.Flush();
    }

    [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialog
    {
        [PreserveSig]
        int Show(IntPtr parent);
        void SetFileTypes(uint count, [MarshalAs(UnmanagedType.LPArray)] COMDLG_FILTERSPEC[] filters);
        void SetFileTypeIndex(uint index);
        void GetFileTypeIndex(out uint index);
        void Advise(IFileDialogEvents events, out uint cookie);
        void Unadvise(uint cookie);
        void SetOptions(uint options);
        void GetOptions(out uint options);
        void SetDefaultFolder(IShellItem folder);
        void SetFolder(IShellItem folder);
        void GetFolder(out IShellItem folder);
        void GetCurrentSelection(out IShellItem item);
        void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
        void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
        void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
        void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
        void GetResult(out IShellItem item);
        void AddPlace(IShellItem item, uint placement);
        void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string extension);
        void Close(int result);
        void SetClientGuid(ref Guid guid);
        void ClearClientData();
        void SetFilter(IntPtr filter);
    }

    [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellItem
    {
        void BindToHandler(IntPtr bind, ref Guid handler, ref Guid iid, out IntPtr result);
        void GetParent(out IShellItem parent);
        void GetDisplayName(uint form, out IntPtr name);
        void GetAttributes(uint mask, out uint attributes);
        void Compare(IShellItem other, uint hint, out int order);
    }

    [ComImport, Guid("973510db-7d7f-452b-8975-74a85828d354"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IFileDialogEvents
    {
        [PreserveSig]
        int OnFileOk(IFileDialog dialog);
        [PreserveSig]
        int OnFolderChanging(IFileDialog dialog, IShellItem folder);
        [PreserveSig]
        int OnFolderChange(IFileDialog dialog);
        [PreserveSig]
        int OnSelectionChange(IFileDialog dialog);
        [PreserveSig]
        int OnShareViolation(IFileDialog dialog, IShellItem item, out uint response);
        [PreserveSig]
        int OnTypeChange(IFileDialog dialog);
        [PreserveSig]
        int OnOverwrite(IFileDialog dialog, IShellItem item, out uint response);
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct COMDLG_FILTERSPEC
    {
        [MarshalAs(UnmanagedType.LPWStr)]
        public string Name;
        [MarshalAs(UnmanagedType.LPWStr)]
        public string Spec;
    }
}
