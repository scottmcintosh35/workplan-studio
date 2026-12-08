<%@ Page Language="C#" %>
<%@ Import Namespace="System.IO" %>
<%@ Import Namespace="System.Diagnostics" %>
<script runat="server">
static readonly System.Threading.Semaphore Slots=new System.Threading.Semaphore(2,2);
void Fail(int status){Response.StatusCode=status;Response.TrySkipIisCustomErrors=true;}
void Page_Load(object sender, EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);
 if(!PlannerAccess.CanEdit(PlannerAccess.Resolve(Context.User))){Fail(403);return;}
 if(Request.HttpMethod!="POST"||Request.Headers["X-Meridian"]!="convert"){Fail(400);return;}
 if(Request.ContentLength<=0||Request.ContentLength>3000000){Fail(413);return;}
 if(!Slots.WaitOne(0)){Fail(429);return;}
 string job=Path.Combine(Server.MapPath("~/App_Data"),"import-"+Guid.NewGuid().ToString("N"));
 try{
   string reader=Path.Combine(Directory.GetParent(Server.MapPath("~/").TrimEnd('\\')).FullName,"MPPReader-16.10");
   if(!File.Exists(Path.Combine(reader,@"jre\bin\java.exe"))){Fail(503);return;}
   Directory.CreateDirectory(job);
   using(var file=File.Create(Path.Combine(job,"input.mpp"))){
     Request.InputStream.CopyTo(file);
     file.Position=0;
     foreach(byte b in new byte[]{208,207,17,224,161,177,26,225})if(file.ReadByte()!=b){Fail(415);return;}
   }
   int result=ConvertMpp(reader,job);
   if(result!=200){Fail(result);return;}
   Response.ContentType="application/xml";
   Response.BinaryWrite(File.ReadAllBytes(Path.Combine(job,"output.xml")));
 }catch(System.ComponentModel.Win32Exception){Fail(503);}
 catch(IOException){Fail(500);}
 finally{try{if(Directory.Exists(job))Directory.Delete(job,true);}finally{Slots.Release();}}
}
public static int ConvertMpp(string reader,string job){
 var info=new ProcessStartInfo(Path.Combine(reader,@"jre\bin\java.exe"));
 info.Arguments="-Xmx256m -Djava.awt.headless=true -XX:-UsePerfData -cp \""+reader+";"+Path.Combine(reader,@"mpxj\lib\*")+"\" MeridianMpp";
 info.WorkingDirectory=job;info.UseShellExecute=false;info.CreateNoWindow=true;
 var output=new FileInfo(Path.Combine(job,"output.xml"));
 using(var process=Process.Start(info)){
   var timer=Stopwatch.StartNew();
   while(!process.WaitForExit(200)){
     output.Refresh();
     if(timer.ElapsedMilliseconds>45000||(output.Exists&&output.Length>24000000)){
       if(!process.HasExited)process.Kill();process.WaitForExit();return 422;
     }
   }
   output.Refresh();
   return process.ExitCode==0&&output.Exists&&output.Length>0&&output.Length<=24000000?200:422;
 }
}
</script>
