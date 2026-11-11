// Starts the fixture with its original Windows command line and inherited standard handles.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

internal static class ForgeWindowsGh
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct StartupInfo
    {
        public int cb;
        public string reserved, desktop, title;
        public int x, y, xSize, ySize, xCountChars, yCountChars, fillAttribute, flags;
        public short showWindow, reserved2;
        public IntPtr reservedPointer, stdin, stdout, stderr;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct ProcessInformation
    {
        public IntPtr process, thread;
        public int processId, threadId;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct StartupInfoEx
    {
        public StartupInfo startup;
        public IntPtr attributes;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CreateProcess(string application, StringBuilder commandLine, IntPtr processAttributes,
        IntPtr threadAttributes, bool inheritHandles, int flags, IntPtr environment, string directory,
        ref StartupInfoEx startup, out ProcessInformation process);
    [DllImport("kernel32.dll")] private static extern IntPtr GetStdHandle(int handle);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetInformationJobObject(IntPtr job, int informationClass, IntPtr information, uint length);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool InitializeProcThreadAttributeList(IntPtr list, int count, int flags, ref IntPtr size);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool UpdateProcThreadAttribute(IntPtr list, uint flags, IntPtr attribute, IntPtr value,
        IntPtr size, IntPtr previousValue, IntPtr returnSize);
    [DllImport("kernel32.dll")] private static extern void DeleteProcThreadAttributeList(IntPtr list);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool GetExitCodeProcess(IntPtr handle, out uint code);
    [DllImport("kernel32.dll", SetLastError = true)] private static extern bool CloseHandle(IntPtr handle);

    private static void Check(bool succeeded, string operation)
    {
        if (!succeeded) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), operation);
    }

    private static void Wait(IntPtr process)
    {
        uint result = WaitForSingleObject(process, 0xffffffff);
        if (result != 0) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "WaitForSingleObject");
    }

    private static int Main()
    {
        string directory = AppDomain.CurrentDomain.BaseDirectory;
        string node = File.ReadAllText(Path.Combine(directory, "node-path.txt"));
        string command = Environment.CommandLine;
        int end = command[0] == '"' ? command.IndexOf('"', 1) + 1 : command.IndexOf(' ');
        string arguments = end < 0 ? "" : command.Substring(end);
        var startup = new StartupInfoEx { startup = new StartupInfo { cb = Marshal.SizeOf(typeof(StartupInfoEx)), flags = 0x100,
            stdin = GetStdHandle(-10), stdout = GetStdHandle(-11), stderr = GetStdHandle(-12) } };
        ProcessInformation child = new ProcessInformation();
        var line = new StringBuilder("\"" + node + "\" \"" + Path.Combine(directory, "gh.mjs") + "\"" + arguments);
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        Check(job != IntPtr.Zero, "CreateJobObject");
        bool completed = false;
        IntPtr attributes = IntPtr.Zero;
        IntPtr jobList = IntPtr.Zero;
        bool attributesInitialized = false;
        try
        {
            // A NULL security descriptor creates a non-inheritable handle; enforce it explicitly.
            Check(SetHandleInformation(job, 1, 0), "SetHandleInformation");
            int size = IntPtr.Size == 8 ? 144 : 112;
            IntPtr limits = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.Copy(new byte[size], 0, limits, size);
                Marshal.WriteInt32(limits, 16, 0x2000);
                Check(SetInformationJobObject(job, 9, limits, (uint)size), "SetInformationJobObject");
            }
            finally { Marshal.FreeHGlobal(limits); }
            IntPtr attributeSize = IntPtr.Zero;
            bool sized = InitializeProcThreadAttributeList(IntPtr.Zero, 1, 0, ref attributeSize);
            int sizingError = Marshal.GetLastWin32Error();
            if (sized || sizingError != 122 || attributeSize == IntPtr.Zero)
                throw new System.ComponentModel.Win32Exception(sizingError, "InitializeProcThreadAttributeList size");
            attributes = Marshal.AllocHGlobal(attributeSize);
            Check(InitializeProcThreadAttributeList(attributes, 1, 0, ref attributeSize), "InitializeProcThreadAttributeList");
            attributesInitialized = true;
            jobList = Marshal.AllocHGlobal(IntPtr.Size);
            Marshal.WriteIntPtr(jobList, job);
            // PROC_THREAD_ATTRIBUTE_JOB_LIST assigns the Job as part of process creation.
            Check(UpdateProcThreadAttribute(attributes, 0, new IntPtr(0x0002000d), jobList,
                new IntPtr(IntPtr.Size), IntPtr.Zero, IntPtr.Zero), "UpdateProcThreadAttribute");
            startup.attributes = attributes;
            Check(CreateProcess(node, line, IntPtr.Zero, IntPtr.Zero, true, 0x00080004, IntPtr.Zero, null, ref startup, out child), "CreateProcess");
            Check(ResumeThread(child.thread) != 0xffffffff, "ResumeThread");
            Wait(child.process);
            completed = true;
            uint code;
            Check(GetExitCodeProcess(child.process, out code), "GetExitCodeProcess");
            return unchecked((int)code);
        }
        finally
        {
            if (attributesInitialized) DeleteProcThreadAttributeList(attributes);
            if (attributes != IntPtr.Zero) Marshal.FreeHGlobal(attributes);
            if (jobList != IntPtr.Zero) Marshal.FreeHGlobal(jobList);
            bool jobClosed = false;
            try
            {
                Check(CloseHandle(job), "CloseHandle(job)");
                jobClosed = true;
            }
            finally
            {
                if (child.process != IntPtr.Zero)
                {
                    try
                    {
                        if (!completed && jobClosed) Wait(child.process);
                    }
                    finally
                    {
                        try { Check(CloseHandle(child.thread), "CloseHandle(thread)"); }
                        finally { Check(CloseHandle(child.process), "CloseHandle(process)"); }
                    }
                }
            }
        }
    }
}
