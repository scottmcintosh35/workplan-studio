<%@ Page Language="C#" EnableSessionState="False" %>
<%@ Import Namespace="System.Data" %>
<%@ Import Namespace="System.Data.SqlClient" %>
<script runat="server">
// Administrators: add users, change roles, disable accounts, reset passwords and review the account audit.
string E(object v){return LocalPages.E(v);}
LocalUser me;SqlConnection db;string address;
SqlCommand P(string name){var c=LocalAuth.Proc(db,name);c.Parameters.AddWithValue("@actor",me.Id);return c;}
string When(object v){return v is DateTime?((DateTime)v).ToLocalTime().ToString("yyyy-MM-dd HH:mm"):"Never";}
string Note(string message,bool ok){return message==""?"":"<p class='"+(ok?"success":"error")+"' role="+(ok?"status":"alert")+">"+message+"</p>";}

void List(string message="",bool ok=true,int status=200){
 var rows=new System.Text.StringBuilder();
 using(var cmd=P("dbo.LocalUserList"))using(var r=cmd.ExecuteReader())while(r.Read()){
  bool enabled=r.GetBoolean(5),must=r.GetBoolean(6),locked=r.GetInt32(8)==1;
  string state=!enabled?"<span class='badge danger'>Disabled</span>":locked?"<span class='badge danger'>Locked</span>":must?"<span class='badge neutral'>Temporary password</span>":"<span class='badge good'>Active</span>";
  rows.Append("<tr><td><a href='/users.aspx?id="+r.GetGuid(0)+"'>"+E(r.GetString(1))+"</a></td><td>"+E(r.GetString(2))+"</td><td><span class='badge info'>"+E(r.GetString(4))+"</span></td><td>"+state+"</td><td>"+When(r["LastLoginUtc"])+"</td></tr>");
 }
 string body=Note(message,ok)
  +"<section class=surface><h2>People with access</h2><div class=scroll><table><thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th></tr></thead><tbody>"+rows+"</tbody></table></div></section>"
  +"<section class=surface><h2>Add a user</h2><form method=post action='/users.aspx?op=create'><div class=form-grid>"
  +LocalPages.Field("username","Username","text","",true,"off",64)+LocalPages.Field("full","Full name","text","",true,"off",160)
  +LocalPages.Field("email","Email (optional)","email","",false,"off",254)+LocalPages.RoleSelect("role","Editor")
  +"</div>"+LocalPages.RoleHelp()+"<p><small>A temporary password is created and shown once. The person changes it at first sign-in.</small></p><button>Add user</button></form></section>";
 LocalPages.Render(Context,"Users",body,false,"/users.aspx",true,status);
}

void Edit(Guid id,string message="",bool ok=true,int status=200){
 string body=null;
 using(var cmd=P("dbo.LocalUserList"))using(var r=cmd.ExecuteReader())while(r.Read()){
  if(r.GetGuid(0)!=id)continue;
  bool self=id==me.Id,enabled=r.GetBoolean(5);
  body=Note(message,ok)
   +"<section class=surface><h2>"+E(r.GetString(1))+"</h2><p>Last sign-in: "+When(r["LastLoginUtc"])+(r.GetInt32(8)==1?" · <b>Locked</b> after repeated wrong passwords. Resetting the password unlocks it.":"")+"</p>"
   +"<form method=post action='/users.aspx?op=update' data-enabled="+(enabled?"true":"false")+"><input type=hidden name=id value='"+id+"'><input type=hidden name=expected value='"+r.GetGuid(9)+"'><div class=form-grid>"
   +LocalPages.Field("full","Full name","text",r.GetString(2),true,"off",160)+LocalPages.Field("email","Email (optional)","email",r.GetString(3),false,"off",254)
   +LocalPages.RoleSelect("role",r.GetString(4))
   +"<div class=field><label class=switch><input type=checkbox name=enabled value=true"+(enabled?" checked":"")+(self?" disabled":"")+"> Account enabled</label>"
   +(self?"<small>Another administrator must change your role or disable your account.</small><input type=hidden name=enabled value=true>":"")+"</div></div>"
   +LocalPages.RoleHelp()+"<div class=form-footer><button>Save changes</button><a class=btn href='/users.aspx'>Cancel</a></div></form></section>"
   +"<section class=surface><h2>Reset password</h2><p>Creates a new temporary password and signs this person out. They choose their own password at next sign-in.</p>"
   +"<form method=post action='/users.aspx?op=reset'><input type=hidden name=id value='"+id+"'><button>Reset password</button></form></section>";
 }
 if(body==null){List("That account no longer exists.",false,404);return;}
 LocalPages.Render(Context,"Edit user",body,false,"",true,status);
}

void Audit(){
 var rows=new System.Text.StringBuilder();
 using(var cmd=P("dbo.LocalAuditList"))using(var r=cmd.ExecuteReader())while(r.Read())
  rows.Append("<tr><td>"+When(r.GetDateTime(0))+"</td><td>"+E(r.GetString(1))+"</td><td>"+E(r.GetString(2))+"</td><td>"+E(r.GetString(3))+"</td><td>"+E(r.GetString(4))+"</td></tr>");
 string body="<section class=surface><p>The 300 most recent sign-ins, sign-outs and account changes.</p><label for=audit-filter>Filter</label><input id=audit-filter type=search>"
  +"<div class=scroll><table><thead><tr><th>Time</th><th>Account</th><th>Event</th><th>Detail</th><th>Address</th></tr></thead><tbody id=audit-rows>"+rows+"</tbody></table></div><p id=audit-empty hidden>No matching events.</p></section>";
 LocalPages.Render(Context,"Account audit",body,false,"/users.aspx?view=audit",true);
}

void Page_Load(object sender,EventArgs e){
 me=LocalAuth.Current(Context);if(me==null){Response.Redirect("/login.aspx",false);return;}
 if(me.Role!="Administrator"){LocalPages.Render(Context,"Users","<p class=error role=alert>Only administrators can manage users.</p>",false,"",false,403);return;}
 address=LocalAuth.Address(Request);string op=Request.QueryString["op"]??"";
 try{using(db=new SqlConnection(PlannerAccess.Connection)){db.Open();
  if(Request.HttpMethod=="GET"){
   Guid id;
   if(Request.QueryString["view"]=="audit")Audit();
   else if(Guid.TryParse(Request.QueryString["id"],out id))Edit(id);
   else List();
   return;
  }
  if(Request.HttpMethod!="POST"){Response.StatusCode=405;return;}
  string role=Request.Form["role"]??"",full=(Request.Form["full"]??"").Trim(),email=(Request.Form["email"]??"").Trim();
  if(op=="create"){
   string name=(Request.Form["username"]??"").Trim();
   if(!LocalPages.Profile(name,full,email)||Array.IndexOf(LocalAuth.Roles,role)<0){List("Check the username (letters, digits, . _ -), name and email.",false,400);return;}
   string temp=LocalAuth.NewTemporaryPassword();
   using(var cmd=P("dbo.LocalUserCreate")){
    cmd.Parameters.AddWithValue("@username",name);cmd.Parameters.AddWithValue("@full",full);cmd.Parameters.AddWithValue("@email",email);
    cmd.Parameters.AddWithValue("@role",role);cmd.Parameters.AddWithValue("@hash",LocalAuth.Hash(temp));cmd.Parameters.AddWithValue("@address",address);
    try{cmd.ExecuteNonQuery();}catch(SqlException ex){if(ex.Number==50611||ex.Number==2627||ex.Number==2601){List("That username is in use.",false,409);return;}throw;}
   }
   List("Added "+E(name)+". Temporary password: <code class=temp-password>"+E(temp)+"</code> Give it to them privately; it is not shown again.",true);return;
  }
  Guid target;if(!Guid.TryParse(Request.Form["id"],out target)){List("Select a user.",false,400);return;}
  if(op=="update"){
   Guid expected;bool enabled=Request.Form.GetValues("enabled")!=null;
   if(!LocalPages.Profile("x",full,email)||Array.IndexOf(LocalAuth.Roles,role)<0||!Guid.TryParse(Request.Form["expected"],out expected)){Edit(target,"Check the name and email.",false,400);return;}
   using(var cmd=P("dbo.LocalUserUpdate")){
    cmd.Parameters.AddWithValue("@id",target);cmd.Parameters.AddWithValue("@full",full);cmd.Parameters.AddWithValue("@email",email);cmd.Parameters.AddWithValue("@role",role);
    cmd.Parameters.AddWithValue("@enabled",enabled);cmd.Parameters.AddWithValue("@expected",expected);cmd.Parameters.AddWithValue("@address",address);
    try{cmd.ExecuteNonQuery();}catch(SqlException ex){
     string m=ex.Number==50613?"Someone else changed this account. Review it and save again.":ex.Number==50614?"Another administrator must change your role or disable your account.":ex.Number==50615?"Keep at least one enabled administrator.":ex.Number==50612?"That account no longer exists.":null;
     if(m==null)throw;Edit(target,m,false,409);return;}
   }
   List("Saved changes.",true);return;
  }
  if(op=="reset"){
   string temp=LocalAuth.NewTemporaryPassword();
   using(var cmd=P("dbo.LocalUserResetPassword")){cmd.Parameters.AddWithValue("@id",target);cmd.Parameters.AddWithValue("@hash",LocalAuth.Hash(temp));cmd.Parameters.AddWithValue("@address",address);cmd.ExecuteNonQuery();}
   Edit(target,"New temporary password: <code class=temp-password>"+E(temp)+"</code> Give it to them privately; it is not shown again.",true);return;
  }
  Response.StatusCode=400;
 }}catch(SqlException){LocalPages.Render(Context,"Users","<p class=error role=alert>The account database is unavailable. Try again shortly.</p>",false,"",true,503);}
}
</script>
