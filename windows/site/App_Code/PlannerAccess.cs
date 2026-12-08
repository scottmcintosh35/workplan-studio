using System;
using System.Configuration;
using System.Data;
using System.Data.SqlClient;
using System.Security.Principal;
using System.Web;

public static class PlannerAccess {
    // Set by Install-WorkplanStudio.ps1 in web.config.
    public static readonly string Connection=ConfigurationManager.ConnectionStrings["Workplan"].ConnectionString;
    static LocalUser User(IPrincipal principal){
        var user=principal==null?null:principal.Identity as LocalUser;
        if(user==null)throw new HttpException(403,"Sign-in required.");
        return user;
    }
    public static string Sid(IPrincipal principal){return User(principal).Sid;}
    public static string Inherited(IPrincipal principal){return User(principal).Role;}
    public static string Resolve(IPrincipal principal,bool observe=false){
        var user=User(principal);
        try{
            using(var db=new SqlConnection(Connection)){
                db.Open();
                using(var cmd=db.CreateCommand()){
                    cmd.CommandType=CommandType.StoredProcedure;
                    cmd.Parameters.AddWithValue("@sid",user.Sid);
                    cmd.Parameters.AddWithValue("@inherited",user.Role);
                    if(observe){
                        cmd.CommandText="dbo.CountyObserveAccount";
                        cmd.Parameters.AddWithValue("@name",user.Name);
                        cmd.ExecuteNonQuery();cmd.Parameters.RemoveAt("@name");
                    }
                    cmd.CommandText="dbo.CountyResolveRole";
                    string role=Convert.ToString(cmd.ExecuteScalar());
                    return role=="Blocked"?"":role;
                }
            }
        }catch(SqlException){throw new HttpException(503,"The planner permission service is unavailable.");}
    }
    public static bool CanEdit(string role){return role=="Administrator"||role=="Manager"||role=="Editor";}
}
