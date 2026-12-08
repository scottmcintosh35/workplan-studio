<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Collections.Generic" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<%@ Import Namespace="System.Web.Script.Serialization" %>
<script runat="server">
static readonly string Connection=PlannerAccess.Connection;
JavaScriptSerializer json=new JavaScriptSerializer(){MaxJsonLength=4000000};
string Field(Dictionary<string,object> item,string key){object val;return item.TryGetValue(key,out val)?Convert.ToString(val):"";}
void Fail(int code,string message){Response.StatusCode=code;Response.TrySkipIisCustomErrors=true;Response.Write(json.Serialize(new{error=message}));}
string RemoveProject(string data,int number,string key,string name){
 var list=json.Deserialize<List<Dictionary<string,object>>>(data);
 int index=number-1;
 if(index<0||index>=list.Count)throw new InvalidOperationException("Refresh the project list.");
 for(int i=0;i<list.Count;i++)if(Field(list[i],"key")=="")list[i]["key"]="original-"+i;
 if(Field(list[index],"key")!=key||Field(list[index],"name")!=name)throw new InvalidOperationException("The selected project changed.");
 for(int i=0;i<list.Count;i++){
   if(i==index)continue;
   var p=list[i];int master;
   if(int.TryParse(Field(p,"master"),out master)){
     if(master==index)throw new InvalidOperationException("Move the child projects out of this master project first.");
     if(master>index)p["master"]=master-1;
   }
   var tasks=p["tasks"] as System.Collections.IEnumerable;
   foreach(Dictionary<string,object> task in tasks){
     string external=Field(task,"external");if(external.Trim()=="")continue;
     var rewritten=new List<string>();
     foreach(string raw in external.Split(',')){
       if(raw.Trim()=="")continue;
       string[] parts=raw.Trim().Split('#');int target;
       if(parts.Length!=2||!int.TryParse(parts[0],out target))throw new InvalidOperationException("Correct the external link in "+Field(p,"name")+" before deleting.");
       if(target==number)throw new InvalidOperationException("Remove the incoming link from "+Field(p,"name")+" / "+Field(task,"name")+" first.");
       rewritten.Add((target>number?target-1:target)+"#"+parts[1]);
     }
     task["external"]=String.Join(", ",rewritten);
   }
 }
 list.RemoveAt(index);return json.Serialize(list);
}
void Page_Load(object sender,EventArgs e){
 Response.Cache.SetCacheability(HttpCacheability.NoCache);Response.ContentType="application/json";
 var user=Context.User;
 string role=PlannerAccess.Resolve(user,true);bool admin=role=="Administrator";
 if(role==""){Fail(403,"Planner access is required.");return;}
 bool write=Request.HttpMethod=="POST";if(!write&&Request.HttpMethod!="GET"){Fail(405,"Unknown method.");return;}
 if(write&&(!admin||Request.Headers["X-Meridian"]!="county")){Fail(403,"A planner administrator is required.");return;}
 try{using(var db=new SqlConnection(Connection)){db.Open();using(var c=db.CreateCommand()){
 c.CommandType=CommandType.StoredProcedure;
 if(!write){c.CommandText="dbo.CountyVisit";c.Parameters.AddWithValue("@actor",user.Identity.Name);
 using(var r=c.ExecuteReader()){r.Read();Response.Write(json.Serialize(new{title=r.GetString(0),revision=r.GetGuid(1),online=r.GetInt32(2),role=role}));}return;}
 Guid rev;if(!Guid.TryParse(Request.Headers["X-Revision"],out rev)){Fail(409,"Refresh the page.");return;}
 string op=Request.QueryString["op"],name=(Request.Unvalidated.Form["name"]??"");
 if(op=="rename"){name=name.Trim();if(name.Length==0||name.Length>80){Fail(400,"Use 1 to 80 characters.");return;}c.CommandText="dbo.CountyRename";c.Parameters.AddWithValue("@name",name);}
 else if(op=="delete"){int n;string key=Request.Form["key"];
 if(!int.TryParse(Request.Form["number"],out n)||String.IsNullOrEmpty(key)){Fail(400,"Select a project.");return;}
 c.CommandText="dbo.ReadWorkspace";string old;
 using(var r=c.ExecuteReader()){if(!r.Read()||r.GetGuid(0)!=rev){Fail(409,"A teammate saved changes. Refresh first.");return;}old=r.GetString(1);}
 string updated=RemoveProject(old,n,key,name);
 c.CommandText="dbo.CountyDelete";c.Parameters.AddWithValue("@actor",user.Identity.Name);c.Parameters.AddWithValue("@number",n);c.Parameters.AddWithValue("@key",key);c.Parameters.Add("@payload",SqlDbType.NVarChar,-1).Value=updated;
 }else{Fail(400,"Unknown action.");return;}
 c.Parameters.AddWithValue("@revision",rev);if(Convert.ToInt32(c.ExecuteScalar())!=1){Fail(409,"The workspace or settings changed. Refresh first.");return;}Response.Write("true");
 }}}catch(InvalidOperationException ex){Fail(409,ex.Message);}catch(SqlException){Fail(503,"Database operation unavailable.");}
}
</script>
