import java.io.File;
import org.mpxj.ProjectFile;
import org.mpxj.mpp.MPPReader;
import org.mpxj.mspdi.MSPDIWriter;

public final class MeridianMpp {
    public static void main(String[] args) throws Exception {
        ProjectFile plan = new MPPReader().read(new File("input.mpp"));
        if (plan == null) throw new IllegalArgumentException("Empty schedule");
        new MSPDIWriter().write(plan, "output.xml");
    }
}
