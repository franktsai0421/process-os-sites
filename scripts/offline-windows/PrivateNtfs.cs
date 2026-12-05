// Open one NTFS component at a time relative to its pinned parent handle.
// No junction, file symlink, device path, alternate stream or hard-linked
// capture is accepted. Security descriptors and bytes use the same handle.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using Microsoft.Win32.SafeHandles;
using System.Text;
using System.Text.RegularExpressions;

public sealed class PrivateNtfs : IDisposable {
    [StructLayout(LayoutKind.Sequential)] struct Name { public ushort Length, Maximum; public IntPtr Buffer; }
    [StructLayout(LayoutKind.Sequential)] struct Attributes { public int Length; public IntPtr Root, Name; public uint Flags; public IntPtr Security, Qos; }
    [StructLayout(LayoutKind.Sequential)] struct Status { public IntPtr Result, Info; }
    [StructLayout(LayoutKind.Sequential)] struct FileInfo { public uint Flags; public System.Runtime.InteropServices.ComTypes.FILETIME Created,Accessed,Written; public uint Volume, SizeHigh, SizeLow, Links, IdHigh, IdLow; }
    [DllImport("ntdll.dll")] static extern int NtCreateFile(out SafeFileHandle h,uint access,ref Attributes a,out Status io,IntPtr size,uint flags,uint sharing,uint disposition,uint options,IntPtr ea,uint eaLen);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFileW(string p,uint access,uint share,IntPtr sec,uint mode,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandle(SafeFileHandle h,out FileInfo info);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern uint GetFinalPathNameByHandleW(SafeFileHandle h,StringBuilder output,uint n,uint flags);
    [DllImport("advapi32.dll")] static extern uint GetSecurityInfo(SafeFileHandle h,int type,uint flags,out IntPtr owner,out IntPtr group,out IntPtr dacl,out IntPtr sacl,out IntPtr descriptor);
    [DllImport("advapi32.dll")] static extern uint GetSecurityDescriptorLength(IntPtr p);
    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr p);
    const uint ReadControl=0x20000,ReadAttrs=0x80,Sync=0x100000,ReadData=1;
    readonly List<SafeFileHandle> pins=new List<SafeFileHandle>();
    public FileStream Input {get;private set;}
    static void Reject(string reason){throw new IOException(reason);}
    static SafeFileHandle Child(SafeFileHandle parent,string name,bool folder,bool data,uint share) {
        IntPtr buf=Marshal.StringToHGlobalUni(name),np=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(Name)));
        try {
            var str=new Name{Length=checked((ushort)(name.Length*2)),Maximum=checked((ushort)(name.Length*2+2)),Buffer=buf};
            Marshal.StructureToPtr(str,np,false);
            var a=new Attributes{Length=Marshal.SizeOf(typeof(Attributes)),Root=parent.DangerousGetHandle(),Name=np,Flags=64};
            Status io; SafeFileHandle h;
            int result=NtCreateFile(out h,Sync|ReadControl|ReadAttrs|(data?ReadData:0),ref a,out io,IntPtr.Zero,0,share,1,0x200000u|0x20u|(folder?1u:0x40u),IntPtr.Zero,0);
            GC.KeepAlive(parent);
            if(result<0){if(h!=null)h.Dispose();Reject("HANDOFF_OPEN_REFUSED");}
            return h;
        }finally{Marshal.FreeHGlobal(np);Marshal.FreeHGlobal(buf);}
    }
    static void CheckAcl(SafeFileHandle h){
        IntPtr o,g,d,s,p; if(GetSecurityInfo(h,1,5,out o,out g,out d,out s,out p)!=0) Reject("HANDOFF_ACL_UNREADABLE");
        try{
            var raw=new byte[GetSecurityDescriptorLength(p)];Marshal.Copy(p,raw,0,raw.Length);
            var sd=new RawSecurityDescriptor(raw,0);
            var user=WindowsIdentity.GetCurrent().User;
            if(sd.Owner==null||!sd.Owner.Equals(user)) Reject("HANDOFF_OWNER");
            if(sd.DiscretionaryAcl==null||sd.DiscretionaryAcl.Count==0) Reject("HANDOFF_DACL");
            foreach(GenericAce ace in sd.DiscretionaryAcl){
                var access=ace as CommonAce;
                if(access==null||access.IsCallback||access.AceQualifier!=AceQualifier.AccessAllowed||
                   (!access.SecurityIdentifier.Equals(user)&&!access.SecurityIdentifier.IsWellKnown(WellKnownSidType.LocalSystemSid))) Reject("HANDOFF_DACL");
            }
        }finally{LocalFree(p);}
    }
    public static PrivateNtfs Open(string path,bool directory,bool capture){
        if(String.IsNullOrEmpty(path)||path.Length>245||!Regex.IsMatch(path,@"^[A-Za-z]:\\")||
           !String.Equals(path,Path.GetFullPath(path),StringComparison.OrdinalIgnoreCase)) Reject("HANDOFF_LOCAL_PATH");
        var drive=new DriveInfo(path.Substring(0,3));
        if(drive.DriveType!=DriveType.Fixed||drive.DriveFormat!="NTFS") Reject("HANDOFF_LOCAL_NTFS");
        var parts=path.Substring(3).Split('\\');
        if(parts.Length<(directory?1:2)) Reject("HANDOFF_LOCAL_PATH");
        foreach(var n in parts) if(n.Length==0||n=="."||n==".."||n.EndsWith(".")||n.EndsWith(" ")||
            n.IndexOfAny(Path.GetInvalidFileNameChars())>=0||Regex.IsMatch(n,@"^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)",RegexOptions.IgnoreCase)) Reject("HANDOFF_LOCAL_PATH");
        var lease=new PrivateNtfs();
        try{
            var root=CreateFileW(drive.RootDirectory.FullName,ReadAttrs,7,IntPtr.Zero,3,0x02000000,IntPtr.Zero);
            lease.pins.Add(root);if(root.IsInvalid)Reject("HANDOFF_LOCAL_NTFS");
            var parent=root;
            for(int i=0;i<parts.Length;i++){
                bool last=i==parts.Length-1,folder=!last||directory,privatePath=last||(!directory&&i==parts.Length-2);
                // Ancestors are traversed by handle; the approved capture and
                // its private parent deny conflicting writers/deleters.
                uint share=privatePath?(capture||folder?1u:3u):7u;
                var h=Child(parent,parts[i],folder,capture&&last&&!directory,share);
                lease.pins.Add(h);FileInfo st;
                if(!GetFileInformationByHandle(h,out st)||(st.Flags&0x400)!=0||((st.Flags&0x10)!=0)!=folder) Reject("HANDOFF_REPARSE_OR_TYPE");
                if(privatePath)CheckAcl(h);
                if(last){
                    var final=new StringBuilder(512);
                    uint n=GetFinalPathNameByHandleW(h,final,(uint)final.Capacity,0);
                    if(n==0||n>=final.Capacity||!String.Equals(final.ToString(),@"\\?\"+path,StringComparison.OrdinalIgnoreCase)) Reject("HANDOFF_PATH_CHANGED");
                    if(!directory&&st.Links!=1)Reject("HANDOFF_MULTIPLE_LINKS");
                    if(capture){
                        if(folder||st.SizeHigh!=0||st.SizeLow==0||st.SizeLow>1040u*1024u*1024u) Reject("HANDOFF_SIZE");
                        lease.Input=new FileStream(h,FileAccess.Read,65536,false);
                    }
                }
                parent=h;
            }
            return lease;
        }catch{lease.Dispose();throw;}
    }
    public void Dispose(){if(Input!=null)Input.Dispose();for(int i=pins.Count-1;i>=0;i--)pins[i].Dispose();pins.Clear();}
}
